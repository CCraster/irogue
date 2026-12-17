import type { CSSProperties, SyntheticEvent } from 'react';
export function Scene({ image, quality = 'high', kind = 'home' }: { image: string; quality?: 'high' | 'eco'; kind?: string }) {
  return <div className={`scene scene-${kind}`} aria-hidden="true"><img className="scene-image" src={image} onError={hideFailedDecoration} alt=""/><div className="scene-shade"/><div className="energy-ring"/><div className="conduit"/>{Array.from({ length: quality === 'high' ? 22 : 8 }, (_, i) => <i className="ember" key={i} style={{ left: `${(i * 37 + 11) % 100}%`, '--drift': `${(i % 5 - 2) * 35}px`, animationDelay: `${-i * .71}s`, animationDuration: `${6 + i % 7}s` } as CSSProperties}/>)}</div>;
}

/** 背景、立绘和徽章加载失败时保留底色与排版，避免出现浏览器的破图边框。 */
export function hideFailedDecoration(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.style.visibility = 'hidden';
}
