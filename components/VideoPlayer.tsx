export function VideoPlayer({ src, label }: { src: string; label: string }) {
  return (
    <div className="video-frame">
      {/* Captions are burned into the picture, so no separate track is needed. */}
      <video controls playsInline preload="metadata" src={src} aria-label={label} />
    </div>
  );
}
