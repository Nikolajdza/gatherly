"use client";

import {
  VISION_CATEGORIES_PER_BOARD,
  VISION_IMAGES_PER_CATEGORY,
  type VisionBoardView,
  type VisionCategory,
  type VisionImage,
} from "@gatherly/shared";
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, ImagePlus, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { ImagePrepError, prepareImage } from "@/lib/image-prep";
import { BackendError, type StudioBackend } from "@/lib/studio/backend";

const palette = [
  { tint: "#f3ecf8", ink: "#6d4a8c" },
  { tint: "#fbe9e3", ink: "#b0523a" },
  { tint: "#fcebf0", ink: "#b24d74" },
  { tint: "#e6f2ea", ink: "#3f7a5c" },
  { tint: "#fdf3dc", ink: "#a8781f" },
  { tint: "#eff1f5", ink: "#5f6675" },
  { tint: "#e6eef9", ink: "#3d68a3" },
  { tint: "#e4f0f1", ink: "#2f6470" },
  { tint: "#f1eee9", ink: "#6f6458" },
];
const VISIBLE_TILES = 6;
const ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
const IMAGE_DRAG_TYPE = "application/x-gatherly-vision-image";

type Pending = { key: string; categoryId: string; name: string; previewUrl: string | null; progress: number; stage: "prep" | "upload" };
type Lightbox = { categoryId: string; imageId: string };

export function VisionBoard({
  t,
  board,
  editable,
  backend,
  onChange,
  notify,
}: {
  t: Dictionary;
  board: VisionBoardView;
  editable: boolean;
  backend?: StudioBackend;
  onChange?: (board: VisionBoardView) => void;
  notify?: (text: string, tone?: "ok" | "error") => void;
}) {
  const v = t.vision;
  const [pending, setPending] = useState<Pending[]>([]);
  const [lightbox, setLightbox] = useState<Lightbox | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const urlCache = useRef(new Map<string, { version: string; url: string | null }>());
  const canEdit = editable && Boolean(backend);

  // Signed URLs rotate on every response; keep the first one per file version so photos don't reload.
  const categories = useMemo(() => {
    const cache = urlCache.current;
    return board.categories.map((category) => ({
      ...category,
      images: category.images.map((image) => {
        const cached = cache.get(image.id);
        if (cached && cached.version === image.version && cached.url) return { ...image, url: cached.url };
        cache.set(image.id, { version: image.version, url: image.url });
        return image;
      }),
    }));
  }, [board]);

  const errorText = useCallback(
    (error: unknown) => {
      if (error instanceof ImagePrepError) return error.reason === "type" ? v.errorType : error.reason === "size" ? v.errorSize : v.errorDecode;
      if (error instanceof BackendError) {
        if (error.message === "TOO_MANY_IMAGES") return v.errorLimitImages;
        if (error.message === "TOO_MANY_CATEGORIES") return v.errorLimitCategories;
      }
      return v.errorUpload;
    },
    [v],
  );

  const run = useCallback(
    async (work: () => Promise<VisionBoardView>) => {
      setBusy(true);
      try {
        onChange?.(await work());
        return true;
      } catch (error) {
        notify?.(errorText(error), "error");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [errorText, notify, onChange],
  );

  const upload = useCallback(
    async (categoryId: string, files: File[], replaceImageId?: string) => {
      if (!backend || files.length === 0) return;
      const category = board.categories.find((entry) => entry.id === categoryId);
      const room = replaceImageId ? 1 : VISION_IMAGES_PER_CATEGORY - (category?.images.length ?? 0) - pending.filter((p) => p.categoryId === categoryId).length;
      if (room <= 0) {
        notify?.(v.errorLimitImages, "error");
        return;
      }
      if (files.length > room) notify?.(v.errorLimitImages, "error");
      const batch = files.slice(0, room).map((file) => ({ file, key: `${Date.now()}-${Math.random().toString(36).slice(2)}` }));
      setPending((current) => [
        ...current,
        ...batch.map(({ file, key }) => ({ key, categoryId, name: file.name, previewUrl: null, progress: 0, stage: "prep" as const })),
      ]);
      const patch = (key: string, value: Partial<Pending>) =>
        setPending((current) => current.map((entry) => (entry.key === key ? { ...entry, ...value } : entry)));
      const drop = (key: string) =>
        setPending((current) => {
          const entry = current.find((item) => item.key === key);
          if (entry?.previewUrl) URL.revokeObjectURL(entry.previewUrl);
          return current.filter((item) => item.key !== key);
        });

      let succeeded = 0;
      const queue = [...batch];
      const worker = async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          const { file, key } = next;
          try {
            const prepared = await prepareImage(file);
            patch(key, { previewUrl: prepared.previewUrl, stage: "upload" });
            const view = await backend.uploadVisionImage(
              categoryId,
              { file: prepared.blob, fileName: prepared.fileName, mimeType: prepared.mimeType, width: prepared.width, height: prepared.height, replaceImageId },
              (fraction) => patch(key, { progress: fraction }),
            );
            succeeded += 1;
            onChange?.(view);
          } catch (error) {
            notify?.(`${file.name}: ${errorText(error)}`, "error");
          } finally {
            drop(key);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, batch.length) }, worker));
      if (succeeded > 1) {
        try {
          onChange?.(await backend.getVision());
        } catch {
          // The per-upload responses already reflect the new photos.
        }
      }
    },
    [backend, board.categories, errorText, notify, onChange, pending, v.errorLimitImages],
  );

  const moveCategory = (index: number, delta: number) => {
    if (!backend) return;
    const order = board.categories.map((category) => category.id);
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target]!, order[index]!];
    onChange?.({ categories: order.map((id, position) => ({ ...board.categories.find((c) => c.id === id)!, position })) });
    void run(() => backend.reorderVisionCategories(order));
  };

  const reorderImages = (categoryId: string, orderedIds: string[]) => {
    if (!backend) return;
    onChange?.({
      categories: board.categories.map((category) =>
        category.id === categoryId
          ? { ...category, images: orderedIds.map((id, position) => ({ ...category.images.find((image) => image.id === id)!, position })) }
          : category,
      ),
    });
    void run(() => backend.reorderVisionImages(categoryId, orderedIds));
  };

  const open = lightbox ? categories.find((category) => category.id === lightbox.categoryId) : undefined;
  const openIndex = open ? open.images.findIndex((image) => image.id === lightbox?.imageId) : -1;

  useEffect(() => {
    if (lightbox && (!open || openIndex < 0)) setLightbox(null);
  }, [lightbox, open, openIndex]);

  if (categories.length === 0 && !canEdit) {
    return <div className="card empty"><p className="muted" style={{ margin: 0 }}>{v.readOnlyEmpty}</p></div>;
  }

  return (
    <>
      <div className="vb-grid">
        {categories.map((category, index) => (
          <CategoryCard
            key={category.id}
            t={t}
            index={index}
            total={categories.length}
            category={category}
            pending={pending.filter((entry) => entry.categoryId === category.id)}
            editable={canEdit}
            editing={editing === category.id}
            busy={busy}
            center={categories.length === 9 && index === 4}
            onEdit={() => setEditing(category.id)}
            onCancelEdit={() => setEditing(null)}
            onSave={async (title, description) => {
              if (!backend) return;
              if (await run(() => backend.updateVisionCategory(category.id, { title, description }))) setEditing(null);
            }}
            onDelete={() => {
              if (!backend || !window.confirm(v.deleteCategoryConfirm)) return;
              void run(() => backend.removeVisionCategory(category.id));
            }}
            onMove={(delta) => moveCategory(index, delta)}
            onFiles={(files) => void upload(category.id, files)}
            onOpen={(imageId) => setLightbox({ categoryId: category.id, imageId })}
            onReorder={(orderedIds) => reorderImages(category.id, orderedIds)}
          />
        ))}

        {canEdit ? (
          adding ? (
            <div className="vb-card vb-card-new" style={tintStyle(categories.length)}>
              <CategoryForm
                t={t}
                initialTitle=""
                initialDescription=""
                busy={busy}
                onCancel={() => setAdding(false)}
                onSave={async (title, description) => {
                  if (!backend) return;
                  if (await run(() => backend.createVisionCategory({ title, description }))) setAdding(false);
                }}
              />
            </div>
          ) : categories.length < VISION_CATEGORIES_PER_BOARD ? (
            <button type="button" className="vb-card vb-add" onClick={() => setAdding(true)}>
              <span className="vb-add-icon"><Plus size={22} /></span>
              <strong>{v.addCategory}</strong>
              {categories.length === 0 ? <span className="small muted">{v.emptyBoardCta}</span> : null}
            </button>
          ) : null
        ) : null}
      </div>

      {open && openIndex >= 0 ? (
        <LightboxView
          t={t}
          category={open}
          index={openIndex}
          editable={canEdit}
          busy={busy}
          onClose={() => setLightbox(null)}
          onGo={(nextIndex) => {
            const image = open.images[nextIndex];
            if (image) setLightbox({ categoryId: open.id, imageId: image.id });
          }}
          onCaption={(caption) => backend && run(() => backend.updateVisionImage(open.images[openIndex]!.id, caption))}
          onMove={(delta) => {
            const ids = open.images.map((image) => image.id);
            const target = openIndex + delta;
            if (target < 0 || target >= ids.length) return;
            [ids[openIndex], ids[target]] = [ids[target]!, ids[openIndex]!];
            reorderImages(open.id, ids);
          }}
          onReplace={(file) => void upload(open.id, [file], open.images[openIndex]!.id)}
          onDelete={() => {
            if (!backend || !window.confirm(v.deleteImageConfirm)) return;
            void run(() => backend.removeVisionImage(open.images[openIndex]!.id));
          }}
        />
      ) : null}
    </>
  );
}

function tintStyle(index: number): CSSProperties {
  const colors = palette[index % palette.length]!;
  return { "--vb-tint": colors.tint, "--vb-ink": colors.ink } as CSSProperties;
}

function hasFiles(event: DragEvent) {
  return Array.from(event.dataTransfer.types).includes("Files");
}

function CategoryCard({
  t,
  index,
  total,
  category,
  pending,
  editable,
  editing,
  busy,
  center,
  onEdit,
  onCancelEdit,
  onSave,
  onDelete,
  onMove,
  onFiles,
  onOpen,
  onReorder,
}: {
  t: Dictionary;
  index: number;
  total: number;
  category: VisionCategory;
  pending: Pending[];
  editable: boolean;
  editing: boolean;
  busy: boolean;
  center: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onSave: (title: string, description: string) => Promise<void>;
  onDelete: () => void;
  onMove: (delta: number) => void;
  onFiles: (files: File[]) => void;
  onOpen: (imageId: string) => void;
  onReorder: (orderedIds: string[]) => void;
}) {
  const v = t.vision;
  const input = useRef<HTMLInputElement>(null);
  const [dropping, setDropping] = useState(false);
  const images = category.images;
  const visible = images.slice(0, VISIBLE_TILES);
  const hidden = images.length - visible.length;
  const layout = images.length >= 3 ? "many" : images.length === 2 ? "two" : "one";

  const onTileDrop = (event: DragEvent, targetId: string) => {
    const draggedId = event.dataTransfer.getData(IMAGE_DRAG_TYPE);
    if (!draggedId || draggedId === targetId) return;
    event.preventDefault();
    event.stopPropagation();
    const ids = images.map((image) => image.id).filter((id) => id !== draggedId);
    const at = ids.indexOf(targetId);
    if (at < 0 || !images.some((image) => image.id === draggedId)) return;
    ids.splice(at, 0, draggedId);
    onReorder(ids);
  };

  return (
    <article
      className={`vb-card${center ? " vb-center" : ""}${dropping ? " vb-dropping" : ""}`}
      style={tintStyle(index)}
      onDragOver={(event) => {
        if (!editable || !hasFiles(event)) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(event) => {
        if (!editable || !hasFiles(event)) return;
        event.preventDefault();
        setDropping(false);
        onFiles(Array.from(event.dataTransfer.files));
      }}
    >
      {editing ? (
        <CategoryForm t={t} initialTitle={category.title} initialDescription={category.description} busy={busy} onCancel={onCancelEdit} onSave={onSave} />
      ) : (
        <header className="vb-head">
          <span className="vb-index">{String(index + 1).padStart(2, "0")}</span>
          <div className="vb-titles">
            <h3>{category.title}</h3>
          </div>
          {editable ? (
            <div className="vb-tools">
              <button type="button" className="vb-tool" aria-label={t.common.edit} title={t.common.edit} onClick={onEdit}><Pencil size={14} /></button>
              <button type="button" className="vb-tool" aria-label={v.moveEarlier} title={v.moveEarlier} disabled={index === 0 || busy} onClick={() => onMove(-1)}><ArrowLeft size={14} /></button>
              <button type="button" className="vb-tool" aria-label={v.moveLater} title={v.moveLater} disabled={index === total - 1 || busy} onClick={() => onMove(1)}><ArrowRight size={14} /></button>
              <button type="button" className="vb-tool danger" aria-label={v.deleteCategory} title={v.deleteCategory} disabled={busy} onClick={onDelete}><Trash2 size={14} /></button>
            </div>
          ) : null}
        </header>
      )}
      {!editing && category.description ? <p className="vb-desc">{category.description}</p> : null}

      {images.length > 0 ? (
        <div className={`vb-collage ${layout}`} data-count={visible.length}>
          {visible.map((image, position) => (
            <button
              key={image.id}
              type="button"
              className="vb-tile"
              aria-label={image.caption || v.openPhoto}
              draggable={editable}
              onDragStart={(event) => {
                event.dataTransfer.setData(IMAGE_DRAG_TYPE, image.id);
                event.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(event) => {
                if (Array.from(event.dataTransfer.types).includes(IMAGE_DRAG_TYPE)) event.preventDefault();
              }}
              onDrop={(event) => onTileDrop(event, image.id)}
              onClick={() => onOpen(image.id)}
            >
              <Photo image={image} />
              {image.caption && position === 0 ? <span className="vb-caption">{image.caption}</span> : null}
              {hidden > 0 && position === visible.length - 1 ? <span className="vb-more">+{hidden}</span> : null}
            </button>
          ))}
        </div>
      ) : (
        <button type="button" className="vb-empty" disabled={!editable} onClick={() => input.current?.click()}>
          <ImagePlus size={26} strokeWidth={1.6} />
          <span>{editable ? v.dropHere : v.emptyCategory}</span>
          {editable ? <small>{v.dropHint}</small> : null}
        </button>
      )}

      {pending.length > 0 ? (
        <div className="vb-pending">
          {pending.map((entry) => (
            <div className="vb-pending-item" key={entry.key} title={entry.name}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {entry.previewUrl ? <img src={entry.previewUrl} alt="" /> : <span className="vb-pending-blank" />}
              <span className="vb-progress"><span style={{ width: `${Math.round((entry.stage === "prep" ? 0.05 : Math.max(0.08, entry.progress)) * 100)}%` }} /></span>
              <small>{entry.stage === "prep" ? v.optimizing : v.uploading}</small>
            </div>
          ))}
        </div>
      ) : null}

      {editable ? (
        <footer className="vb-foot">
          <button type="button" className="btn btn-secondary btn-sm" disabled={images.length >= VISION_IMAGES_PER_CATEGORY} onClick={() => input.current?.click()}>
            <ImagePlus size={15} /> {v.addPhotos}
          </button>
          <span className="small faint">{images.length} {v.photos}</span>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              onFiles(files);
            }}
          />
        </footer>
      ) : images.length > 0 ? (
        <footer className="vb-foot"><span className="small faint">{images.length} {v.photos}</span></footer>
      ) : null}

      {dropping ? <div className="vb-drop-overlay"><ImagePlus size={28} /> {v.dropHere}</div> : null}
    </article>
  );
}

function Photo({ image, large }: { image: VisionImage; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!image.url || failed) return <span className="vb-photo-missing"><ImagePlus size={large ? 32 : 18} /></span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={image.url} alt={image.caption} loading={large ? "eager" : "lazy"} decoding="async" draggable={false} onError={() => setFailed(true)} />;
}

function CategoryForm({
  t,
  initialTitle,
  initialDescription,
  busy,
  onCancel,
  onSave,
}: {
  t: Dictionary;
  initialTitle: string;
  initialDescription: string;
  busy: boolean;
  onCancel: () => void;
  onSave: (title: string, description: string) => Promise<void>;
}) {
  const v = t.vision;
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);
  return (
    <form
      className="vb-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (title.trim()) void onSave(title.trim(), description.trim());
      }}
    >
      <label className="field">{v.categoryTitle}
        <input value={title} maxLength={80} autoFocus required placeholder={v.newCategoryTitle} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="field">{v.categoryDescription} <span className="field-hint">({t.common.optional})</span>
        <textarea value={description} maxLength={500} rows={2} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <div className="row-start">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !title.trim()}><Check size={15} /> {t.common.save}</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel}>{t.common.cancel}</button>
      </div>
    </form>
  );
}

function LightboxView({
  t,
  category,
  index,
  editable,
  busy,
  onClose,
  onGo,
  onCaption,
  onMove,
  onReplace,
  onDelete,
}: {
  t: Dictionary;
  category: VisionCategory;
  index: number;
  editable: boolean;
  busy: boolean;
  onClose: () => void;
  onGo: (index: number) => void;
  onCaption: (caption: string) => unknown;
  onMove: (delta: number) => void;
  onReplace: (file: File) => void;
  onDelete: () => void;
}) {
  const v = t.vision;
  const image = category.images[index]!;
  const [caption, setCaption] = useState(image.caption);
  const replaceInput = useRef<HTMLInputElement>(null);
  const count = category.images.length;

  useEffect(() => setCaption(image.caption), [image.id, image.caption]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement | null)?.closest("input, textarea")) return;
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft" && index > 0) onGo(index - 1);
      if (event.key === "ArrowRight" && index < count - 1) onGo(index + 1);
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [count, index, onClose, onGo]);

  const saveCaption = () => {
    if (caption.trim() !== image.caption) void onCaption(caption.trim());
  };

  return (
    <div className="vb-lightbox" role="dialog" aria-modal="true" aria-label={category.title} onClick={onClose}>
      <div className="vb-lightbox-inner" onClick={(event) => event.stopPropagation()}>
        <div className="vb-lightbox-top">
          <span className="eyebrow plain" style={{ margin: 0 }}>{category.title} · {index + 1}/{count}</span>
          <button type="button" className="vb-tool" aria-label={t.common.close} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="vb-lightbox-stage">
          <button type="button" className="vb-nav prev" aria-label={v.previous} disabled={index === 0} onClick={() => onGo(index - 1)}><ChevronLeft size={22} /></button>
          <Photo image={image} large />
          <button type="button" className="vb-nav next" aria-label={v.next} disabled={index === count - 1} onClick={() => onGo(index + 1)}><ChevronRight size={22} /></button>
        </div>
        {editable ? (
          <div className="vb-lightbox-edit">
            <label className="field" style={{ flex: 1, minWidth: 220 }}>{v.caption}
              <input
                value={caption}
                maxLength={200}
                placeholder={v.captionPlaceholder}
                onChange={(event) => setCaption(event.target.value)}
                onBlur={saveCaption}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    saveCaption();
                  }
                }}
              />
            </label>
            <div className="row-start" style={{ flexWrap: "wrap" }}>
              <button type="button" className="btn btn-ghost btn-sm" disabled={index === 0 || busy} onClick={() => onMove(-1)}><ArrowLeft size={15} /> {v.moveEarlier}</button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={index === count - 1 || busy} onClick={() => onMove(1)}>{v.moveLater} <ArrowRight size={15} /></button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => replaceInput.current?.click()}><RefreshCw size={15} /> {v.replace}</button>
              <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={onDelete}><Trash2 size={15} /> {t.common.delete}</button>
              <input
                ref={replaceInput}
                type="file"
                accept={ACCEPT}
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) onReplace(file);
                }}
              />
            </div>
          </div>
        ) : image.caption ? (
          <p className="vb-lightbox-caption">{image.caption}</p>
        ) : null}
      </div>
    </div>
  );
}
