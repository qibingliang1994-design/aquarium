"""由 motion.py 在 WSL 里调用：读 job.json，跟踪前景，按视频给网格生成动作，存 vertices.npy、animated.glb 和 track.jpg"""
import gc
import json
import sys
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image


def track(job):
    """SAM 2 从首帧的框往后逐帧跟，返回隔帧取用的前景"""
    from transformers import Sam2VideoModel, Sam2VideoProcessor
    count = (job['frames']-1)*job['stride']+1
    cap = cv2.VideoCapture(job['video']); cap.set(cv2.CAP_PROP_POS_FRAMES,job['start'])
    frames = []
    for _ in range(count):
        ok, im = cap.read()
        if not ok: raise SystemExit('视频不够长')
        frames.append(cv2.cvtColor(im,cv2.COLOR_BGR2RGB))
    h, w = frames[0].shape[:2]
    processor, model, masks = Sam2VideoProcessor.from_pretrained(job['sam']), Sam2VideoModel.from_pretrained(job['sam']).to('cuda').eval(), []
    with torch.inference_mode(), torch.autocast('cuda',dtype=torch.bfloat16):
        s = processor.init_video_session(video=np.stack(frames),inference_device='cuda',video_storage_device='cpu',processing_device='cpu')
        processor.add_inputs_to_inference_session(inference_session=s,frame_idx=0,obj_ids=1,input_boxes=[[job['box']]])
        for o in model.propagate_in_video_iterator(s,start_frame_idx=0):
            m = torch.nn.functional.interpolate(o.pred_masks.float(),size=(h,w),mode='bilinear',align_corners=False)[0,0].cpu().numpy()>0
            if not m.any(): raise SystemExit(f'第 {job["start"]+o.frame_idx} 帧跟丢了，换片段或改 box')
            masks.append(m.astype('uint8')*255)
    del model, s
    gc.collect(); torch.cuda.empty_cache()
    return masks[::job['stride']]


def overview(frames, out):
    """抽 8 帧，前景以外压暗，一眼看出漏跟或带进背景"""
    cells = []
    for i in np.linspace(0,len(frames)-1,8).round().astype(int):
        a = np.asarray(frames[i].convert('RGBA')).astype('f')
        k = np.where(a[...,3:]>127,1,.25)
        cells.append(np.asarray(Image.fromarray((a[...,:3]*k).astype('u1')).resize((480,round(480*a.shape[0]/a.shape[1])))))
    Image.fromarray(np.vstack([np.hstack(cells[:4]),np.hstack(cells[4:])])).save(out/'track.jpg',quality=90)


def main():
    from actionmeshv2.pipeline import ActionMeshV2, ActionMeshV2Config
    from actionmeshv2.video import load_frames, preprocess_frames
    job = json.loads(Path(sys.argv[1]).read_text('utf8')); out, home = Path(job['out']), Path.home()/'amv2'
    frames = load_frames(job['video'],start_frame=job['start'],stride=job['stride'],max_frames=job['frames'])
    if len(frames)!=job['frames']: raise SystemExit('视频不够长')
    if 'box' in job:
        for f, m in zip(frames,track(job)): f.putalpha(Image.fromarray(m))
    overview(frames,out)
    model = ActionMeshV2(*(str(home/n) for n in ('ActionMeshV2','dinov2-large','TripoSG')),config=ActionMeshV2Config(low_vram=True))
    result = model.animate(preprocess_frames(frames,lambda f:f),job['asset'])
    if not np.isfinite(result.vertices).all(): raise SystemExit('动作里有非有限值')
    result.save(str(out),fps=15000/1001)
    np.save(out/'vertices.npy',result.vertices)
    print(result.vertices.shape)


if __name__=='__main__': main()
