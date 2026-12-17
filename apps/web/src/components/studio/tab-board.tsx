"use client";

import type { VisionBoardView } from "@gatherly/shared";
import { Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { VisionBoard } from "@/components/vision/vision-board";
import type { StudioContext } from "./studio";

export function BoardTab({ ctx }: { ctx: StudioContext }) {
  const { t, experience, backend, notify } = ctx;
  const v = t.vision;
  const [board, setBoard] = useState<VisionBoardView | null>(experience.vision ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    backend
      .getVision()
      .then((view) => {
        if (!cancelled) setBoard(view);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [backend]);

  const photoCount = board?.categories.reduce((sum, category) => sum + category.images.length, 0) ?? 0;

  return (
    <div className="stack-lg">
      <div className="row" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <p className="muted" style={{ margin: 0, maxWidth: 640 }}>{v.lede}</p>
        <div className="row-start" style={{ gap: 8 }}>
          {experience.visibility === "private" ? <span className="badge badge-outline"><Lock size={12} /> {v.privateHint}</span> : null}
          {board ? <span className="badge">{board.categories.length} {v.categories} · {photoCount} {v.photos}</span> : null}
        </div>
      </div>

      {board ? (
        <VisionBoard t={t} board={board} editable={ctx.canManage} backend={backend} onChange={setBoard} notify={notify} />
      ) : failed ? (
        <div className="notice wine">{t.common.error}</div>
      ) : (
        <div className="vb-grid">{[0, 1, 2, 3, 4, 5].map((key) => <div className="skeleton" key={key} style={{ height: 300, borderRadius: 24 }} />)}</div>
      )}
    </div>
  );
}
