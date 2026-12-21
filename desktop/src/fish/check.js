/** 通常每格和法线图同大。长鳍鱼只在第一列放整图，后面每列放两个躯干。 */
export function coatGrid({coats,coatBodyHeight,studio}){
  if(studio) return [2,Math.ceil(coats.length/2)];
  return coatBodyHeight ? [1+Math.floor(coats.length/2),1] : [Math.min(coats.length,3),Math.ceil(coats.length/3)];
}

/** 重做过的鱼必须齐全：颜色、法线、粗糙度、鳍厚度、银色反光层（后三个并在 orm 里），以及步态属性。缺一样就当场报错，不拿旧鱼或空白顶替（规格 F1.3、F3.1）
 * @param {any} spec @param {any} a assets.js 的 loadFishAsset 结果 */
export function checkReal(spec, a){
  if(!a) throw new Error(`没有鱼模型：${spec.id}（assets/models/fish_${spec.model}，先运行 npm run assets:fish）`);
  for(const k of ['alb','nor','orm']) if(!a[k]) throw new Error(`${spec.id} 缺贴图通道：${k}`);
  for(const k of ['position','normal','uv','_fin','_piv','_detail','_eye']) if(!a.geometry?.attributes[k]) throw new Error(`${spec.id} 缺网格属性：${k}`);
  if(!a.meta?.swim) throw new Error(`${spec.id} 缺步态参数`);
  if(a.meta.coats){
    const {width,height} = a.nor.image, [cols,rows] = coatGrid(a.meta), h = a.meta.coatBodyHeight;
    if(!a.meta.coats.length || a.meta.coats.length>6 || (h!==undefined && (!Number.isInteger(h) || h<1 || h*2>height)) || [a.alb,a.orm].some(t=>t.image.width!==cols*width || t.image.height!==rows*height))
      throw new Error(`${spec.id} 花色数量或图集尺寸不符`);
  }
}
