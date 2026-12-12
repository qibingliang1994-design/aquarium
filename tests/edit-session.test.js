import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createEditSession } from '../src/editor/edit-session.js';

/* ================================================================
 * 编辑会话（迁移阶段 7）：草稿 / 连续预览 / 离散提交 / 撤销重做 / 保存与取消，
 * 用记录调用的运行时替身验证（不碰 WebGL / DOM）
 * ================================================================ */

const LIM = { x0: -1, x1: 1, z0: -0.5, z1: 0.5 };
const base = () => ({ id: 'classic', name: '经典', theme: 't', tank: 'classic', fish: { tetra: 6 },
  items: [{ id: 'a', type: 'rock', x: 0, z: 0, rot: 0, s: 1, seed: 1 }] });

function fakeRuntime() {
  const rt = {
    doc: base(), applied: [], moved: [],
    apply(d) { rt.applied.push(JSON.parse(JSON.stringify(d))); rt.doc = JSON.parse(JSON.stringify(d)); },
    moveItem(it, preview) { rt.moved.push({ ...it, preview }); },
    limitsOf: () => LIM,
  };
  return rt;
}

describe('编辑会话', () => {
  let rt, store, s;
  beforeEach(() => {
    rt = fakeRuntime();
    store = { save: vi.fn(d => ({ ...JSON.parse(JSON.stringify(d)), saved: true })) };
    s = createEditSession({ runtime: rt, store });
    s.begin();
  });

  it('草稿是克隆：改草稿不动运行中的文档，提交后才应用', () => {
    expect(s.doc).not.toBe(rt.doc);
    expect(s.dirty).toBe(false);
    expect(s.commit(d => { d.fish.tetra = 3; })).toBe(true);
    expect(rt.applied).toHaveLength(1);
    expect(rt.doc.fish.tetra).toBe(3);
    expect(s.dirty).toBe(true);
    expect(s.commit(d => { d.fish.tetra = 3; })).toBe(false);      // 无变化不记历史、不应用
    expect(rt.applied).toHaveLength(1);
  });

  it('连续预览只轻量移动并回钳，松手记一次历史、完整应用一次', () => {
    for (const x of [0.2, 0.6, 1.4]) s.preview('a', { x });
    expect(rt.applied).toHaveLength(0);
    expect(rt.moved).toHaveLength(3);
    expect(s.itemOf('a').x).toBe(1);                                  // 回钳到范围
    expect(s.previewing).toBe(true);
    expect(s.dirty).toBe(true);
    expect(s.endPreview()).toBe(true);
    expect(rt.applied).toHaveLength(1);
    expect(s.canUndo).toBe(true);
    s.undo();
    expect(s.itemOf('a').x).toBe(0);
    expect(s.canUndo).toBe(false);                                    // 三帧拖动只占一条历史
    expect(s.preview('nope', { x: 1 })).toBeNull();
  });

  it('预览中撤销：先收尾预览再撤销这一步，不留半截', () => {
    s.commit(d => { d.name = '新名'; });
    s.preview('a', { x: 0.5 });
    s.undo();                                                         // 撤销的是拖动
    expect(s.itemOf('a').x).toBe(0);
    expect(s.doc.name).toBe('新名');
    expect(s.previewing).toBe(false);
    s.undo();
    expect(s.doc.name).toBe('经典');
    s.redo(); s.redo();
    expect(s.doc.name).toBe('新名');
    expect(s.itemOf('a').x).toBe(0.5);
    expect(rt.doc.items[0].x).toBe(0.5);                             // 撤销重做都同步到运行时
    expect(s.redo()).toBe(false);
  });

  it('新改动清空重做栈', () => {
    s.commit(d => { d.theme = 'x'; });
    s.undo();
    expect(s.canRedo).toBe(true);
    s.commit(d => { d.tank = 'reef'; });
    expect(s.canRedo).toBe(false);
  });

  it('保存：写存档、应用规范化版本、会话关闭', () => {
    s.commit(d => { d.fish.tetra = 4; });
    s.preview('a', { z: 0.3 });
    const r = s.save();
    expect(r.ok).toBe(true);
    expect(store.save).toHaveBeenCalledTimes(1);
    expect(store.save.mock.calls[0][0].items[0].z).toBe(0.3);       // 进行中的预览也一起保存
    expect(rt.doc.saved).toBe(true);
    expect(s.open).toBe(false);
    expect(s.dirty).toBe(false);
  });

  it('保存失败：会话保持打开，草稿与历史原样，可重试', () => {
    s.commit(d => { d.fish.tetra = 2; });
    store.save.mockImplementationOnce(() => { throw new Error('存储空间已满'); });
    const r = s.save();
    expect(r.ok).toBe(false);
    expect(r.error.message).toBe('存储空间已满');
    expect(s.open).toBe(true);
    expect(s.dirty).toBe(true);
    expect(s.doc.fish.tetra).toBe(2);
    expect(s.canUndo).toBe(true);
    expect(s.save().ok).toBe(true);                                   // 重试成功
  });

  it('取消：恢复进入编辑时的场景（含鱼数），会话关闭', () => {
    s.commit(d => { d.fish.tetra = 1; d.items = []; });
    const back = s.cancel();
    expect(back.fish.tetra).toBe(6);
    expect(rt.doc.items).toHaveLength(1);
    expect(rt.doc.fish.tetra).toBe(6);
    expect(s.open).toBe(false);
    expect(s.dirty).toBe(false);
  });

  it('取消时进行中的预览直接丢弃，不记历史也不多应用一次', () => {
    s.preview('a', { x: 0.7 });
    const n = rt.applied.length;
    s.cancel();
    expect(rt.applied).toHaveLength(n + 1);
    expect(rt.doc.items[0].x).toBe(0);
  });
});
