"use client";

import { useState } from "react";
import { toast } from "sonner";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StarRating } from "@/app/components/ui/star-rating";
import { MAX_PHOTO_BYTES, MAX_PHOTOS, REVIEW_LIMITS, type OwnReview, type ReviewSettings } from "@/lib/review-rules";

// Shrink before upload: keeps the request small, and re-encoding drops the
// camera's location data.
async function shrinkPhoto(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff"; // transparent PNGs would otherwise turn black
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  for (const quality of [0.82, 0.65, 0.45]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= MAX_PHOTO_BYTES) return new File([blob], "photo.jpg", { type: "image/jpeg" });
  }
  throw new Error("Photo too large");
}

interface ReviewFormProps {
  token: string;
  productId: string;
  defaultName: string;
  existing: OwnReview | null;
  settings: ReviewSettings;
  onSaved: () => void;
  onCancel?: () => void;
}

export function ReviewForm({ token, productId, defaultName, existing, settings, onSaved, onCancel }: ReviewFormProps) {
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [name, setName] = useState(existing?.name ?? defaultName);
  const [title, setTitle] = useState(existing?.title ?? "");
  const [body, setBody] = useState(existing?.body ?? "");
  const [photos, setPhotos] = useState<{ file: File; preview: string }[]>([]);
  const [removePhotos, setRemovePhotos] = useState(false);
  const [busy, setBusy] = useState(false);

  const addPhotos = async (files: FileList | null) => {
    const picked = Array.from(files ?? []).slice(0, MAX_PHOTOS - photos.length);
    if (!picked.length) return;
    setBusy(true);
    try {
      const shrunk = await Promise.all(picked.map(shrinkPhoto));
      setPhotos((current) =>
        [...current, ...shrunk.map((file) => ({ file, preview: URL.createObjectURL(file) }))].slice(0, MAX_PHOTOS)
      );
    } catch {
      toast.error("That photo could not be read. Please try a JPG or PNG.");
    } finally {
      setBusy(false);
    }
  };

  const removePhoto = (index: number) => {
    URL.revokeObjectURL(photos[index].preview);
    setPhotos((current) => current.filter((_, i) => i !== index));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (settings.starRatingsEnabled && settings.starRatingsRequired && !rating) {
      toast.error("Please choose a star rating.");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.set("token", token);
      form.set("productId", productId);
      form.set("name", name);
      form.set("rating", rating ? String(rating) : "");
      form.set("title", title);
      form.set("body", body);
      form.set("removePhotos", String(removePhotos));
      photos.forEach((p) => form.append("photos", p.file));

      const response = await fetch("/api/reviews", { method: "POST", body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not save your review.");
      toast.success("Thank you! Your review will appear once we've approved it.");
      onSaved();
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setBusy(false);
    }
  };

  const field = "w-full rounded-md border border-gray-300 bg-white p-2 text-sm";

  return (
    <form onSubmit={submit} className="space-y-4">
      {settings.starRatingsEnabled && (
        <div>
          <span className="mb-1 block text-sm font-medium">
            Rating{settings.starRatingsRequired ? "" : " (optional)"}
          </span>
          <StarRating value={rating} onChange={setRating} size="large" />
        </div>
      )}

      <label className="block">
        <span className="mb-1 block text-sm font-medium">Name shown with your review</span>
        <input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={REVIEW_LIMITS.name} required />
      </label>

      <label className="block">
        <span className="mb-1 block text-sm font-medium">Title (optional)</span>
        <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={REVIEW_LIMITS.title} />
      </label>

      <label className="block">
        <span className="mb-1 block text-sm font-medium">Your review</span>
        <Textarea
          className="bg-white"
          rows={4}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={REVIEW_LIMITS.body}
          placeholder="How does it smell and burn?"
          required
        />
      </label>

      <div>
        <span className="mb-1 block text-sm font-medium">Photos (optional, up to {MAX_PHOTOS})</span>
        {photos.length > 0 && (
          <ul className="mb-2 flex gap-2">
            {photos.map((photo, index) => (
              <li key={photo.preview} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.preview} alt={`Selected photo ${index + 1}`} className="h-20 w-20 rounded-md object-cover" />
                <button
                  type="button"
                  onClick={() => removePhoto(index)}
                  aria-label={`Remove photo ${index + 1}`}
                  className="absolute -right-1.5 -top-1.5 rounded-full border bg-white p-0.5"
                >
                  <X className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {photos.length < MAX_PHOTOS && (
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            disabled={busy}
            aria-label="Add photos"
            onChange={(e) => {
              addPhotos(e.target.files);
              e.target.value = "";
            }}
            className="block text-sm"
          />
        )}
        {!!existing?.photos.length && photos.length === 0 && (
          <label className="mt-2 flex items-center gap-2 text-sm text-gray-600">
            <input type="checkbox" checked={removePhotos} onChange={(e) => setRemovePhotos(e.target.checked)} />
            Remove the {existing.photos.length === 1 ? "photo" : `${existing.photos.length} photos`} already on this review
          </label>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy} className="bg-[#4A332F] text-white hover:bg-[#3a2824] hover:text-white">
          {busy ? "Please wait..." : existing ? "Update review" : "Submit review"}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

export const REVIEW_STATUS_TEXT: Record<OwnReview["status"], string> = {
  pending: "Your review is waiting for approval.",
  approved: "Your review is published.",
  rejected: "Your review was not published. You can edit it and send it again.",
};
