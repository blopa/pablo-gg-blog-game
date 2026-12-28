"use client";

import { useState } from "react";

export default function YouTubeEmbed({ id }: { id: string }) {
  const [active, setActive] = useState(false);

  return (
    <div className="youtube-embed aspect-video w-full overflow-hidden rounded-box bg-neutral">
      {active ? (
        <iframe
          className="h-full w-full"
          src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1`}
          title="YouTube video"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      ) : (
        <button
          type="button"
          className="group relative block h-full w-full cursor-pointer"
          onClick={() => setActive(true)}
          aria-label="Play video"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="btn btn-circle btn-primary btn-lg group-hover:btn-secondary">▶</span>
          </span>
        </button>
      )}
    </div>
  );
}
