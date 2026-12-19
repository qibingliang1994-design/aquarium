import { describe, expect, it } from 'vitest';
import { BoxGeometry, BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { topAt } from '../desktop/src/build/column.js';
import { specShape } from '../desktop/src/fish/body.js';
import { createField, prepareSync } from '../desktop/src/fish/field.js';
import { SPECIES as WEB } from '../src/entities/fish/species.js';
import { FishState } from '../desktop/src/fish/world.js';

describe('桌面版 r180 轨迹兼容', () => {
  it('海葵依附在原高度，普通落点仍取当前 Raycaster 的命中点', () => {
    // reef 的 anemone-1 下方实际命中的三角形。高度差会传到海葵中心和避障球。
    const geo = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([
      -0.007268320303410292,0.029468581080436707,0.04314962401986122,
      -0.008637906983494759,0.02991442196071148,0.042820170521736145,
      -0.0076864310540258884,0.028620542958378792,0.04385069012641907,
    ], 3));
    geo.setIndex([0,1,2]);
    const rock = new Mesh(geo, new MeshBasicMaterial({ side:DoubleSide }));
    rock.matrixWorld.fromArray([
      -3.0491151761205,0.8114142358098748,-7.3514966898364795,0,
      -3.6827601264879197,6.729297527883565,2.2702054162499965,0,
      6.414060686764846,4.249489583367068,-2.1912699028993323,0,
      -0.06,0.62,-0.1,1,
    ]);
    const x = 0.133, z = -0.066, ray = new Raycaster(new Vector3(x,3,z), new Vector3(0,-1,0));
    expect(topAt([rock], x, z)).toBe(ray.intersectObject(rock, false)[0].point.y);
    expect(topAt([rock], x, z, true)).toBe(0.9953197927844158);
    expect(topAt([rock], 1, 1, true)).toBeNull();
  });

  it('旋转硬景边缘的距离场梯度给出 r180 的小丑鱼转向速度', () => {
    const matrix = new Matrix4().set(0.6,-0.64,0.48,-0.12, 0.8,0.48,-0.36,0.63, 0,0.6,0.8,0.13, 0,0,0,1);
    const solids = [{ geometry:new BoxGeometry(0.16,0.16,0.16), matrix }], field = createField({ x:1, y:1, z:1 }, ()=>0);
    prepareSync(solids); field.set(solids, (x,y,z,r)=>({ c:new Vector3(x,y,z), r }));
    // 轨迹基准用的是换鱼前的网页版小丑。新模型的体长、体高和速度都会改变前探点。
    const spec = WEB.find(s=>s.id==='clown'), view = new FishState(spec, specShape(spec), { k:1 }), v = new Vector3(-0.2,0,0);
    view.steer(field, v, new Vector3(0.22,0.65,0.13), 1, spec, 2, 1/60);
    expect(v.toArray()).toEqual([-0.19732645461680012,0.031008332494304586,-0.0045578547523245335]);
  });
});
