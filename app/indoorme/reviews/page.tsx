"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { AdminButton } from "@/components/ui/admin-button";
import { Textarea } from "@/components/ui/textarea";
import { StarRating } from "@/app/components/ui/star-rating";
import { REVIEW_LIMITS, reviewPhotoUrl } from "@/lib/review-rules";

type Status = "pending" | "approved" | "rejected";

type AdminReview = {
  id: string;
  product_id: string;
  order_id: string | null;
  reviewer_name: string;
  reviewer_email: string;
  rating: number | null;
  title: string | null;
  body: string;
  photos: string[];
  status: Status;
  reply: string | null;
  created_at: string;
  products: { title: string } | null;
  orders: { order_number: string | null } | null;
};

const TABS: { key: Status; label: string }[] = [
  { key: "pending", label: "Pending" },
  { key: "approved", label: "Published" },
  { key: "rejected", label: "Rejected" },
];

const PAGE = 50;

export default function ReviewsPage() {
  const supabase = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const [tab, setTab] = useState<Status>("pending");
  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [limit, setLimit] = useState(PAGE);
  const [total, setTotal] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [list, pending, settings] = await Promise.all([
      supabase
        .from("reviews")
        .select("*, products (title), orders (order_number)", { count: "exact" })
        .eq("status", tab)
        .order("created_at", { ascending: false })
        .limit(limit),
      supabase.from("reviews").select("id", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("store_settings").select("reviews_enabled").limit(1).maybeSingle(),
    ]);
    if (list.error) {
      console.error("Error loading reviews:", list.error);
      toast.error("Failed to load reviews");
    } else {
      setReviews(list.data as AdminReview[]);
      setTotal(list.count ?? 0);
    }
    setPendingCount(pending.count ?? 0);
    if (settings.data) setEnabled(!!settings.data.reviews_enabled);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, limit]);

  useEffect(() => {
    load();
  }, [load]);

  const send = async (id: string, init: RequestInit, success: string) => {
    setBusyId(id);
    const response = await fetch(`/api/admin/reviews/${id}`, {
      ...init,
      headers: { "Content-Type": "application/json" },
    }).catch(() => null);
    if (response?.ok) {
      toast.success(success);
      await load();
    } else {
      const result = await response?.json().catch(() => null);
      toast.error(result?.error || "Something went wrong");
    }
    setBusyId(null);
    return !!response?.ok;
  };

  const setStatus = (id: string, status: Status) =>
    send(id, { method: "PATCH", body: JSON.stringify({ status }) }, status === "approved" ? "Review published" : "Review rejected");

  const saveReply = async (id: string) => {
    if (await send(id, { method: "PATCH", body: JSON.stringify({ reply: replyText }) }, "Reply saved")) {
      setReplyingId(null);
    }
  };

  const remove = (id: string) => {
    if (window.confirm("Delete this review and its photos for good?")) {
      send(id, { method: "DELETE" }, "Review deleted");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Reviews</h1>
        <div className="flex gap-2">
          {TABS.map(({ key, label }) => (
            <AdminButton
              key={key}
              size="sm"
              variant={tab === key ? "default" : "outline"}
              onClick={() => {
                if (key === tab) return;
                setLoading(true);
                setReviews([]);
                setLimit(PAGE);
                setReplyingId(null);
                setTab(key);
              }}
            >
              {label}
              {key === "pending" && pendingCount > 0 ? ` (${pendingCount})` : ""}
            </AdminButton>
          ))}
        </div>
      </div>

      {!enabled && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
          Reviews are turned off, so nothing shows on the store and no request emails are sent.{" "}
          <Link href="/indoorme/settings" className="underline">Turn them on in Settings</Link>.
        </p>
      )}

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-gray-500" />
        </div>
      ) : reviews.length === 0 ? (
        <div className="rounded-lg border py-16 text-center text-sm text-gray-500">
          {tab === "pending" ? "No reviews are waiting for approval." : "Nothing here yet."}
        </div>
      ) : (
        <ul className="space-y-4">
          {reviews.map((review) => (
            <li key={review.id} className="space-y-3 rounded-lg border p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link href={`/products/${review.product_id}`} target="_blank" className="font-medium hover:underline">
                    {review.products?.title ?? "Product"}
                  </Link>
                  <p className="text-sm text-gray-500">
                    {review.reviewer_name} &lt;{review.reviewer_email}&gt;
                    {review.order_id && (
                      <>
                        {" · "}
                        <Link href={`/indoorme/orders/${review.order_id}`} className="underline">
                          Order {review.orders?.order_number ?? review.order_id.slice(0, 8)}
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                <span className="text-xs text-gray-500">{format(new Date(review.created_at), "PPP p")}</span>
              </div>

              {review.rating && <StarRating value={review.rating} readOnly size="small" />}
              {review.title && <h2 className="font-medium">{review.title}</h2>}
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{review.body}</p>

              {review.photos.length > 0 && (
                <div className="flex gap-2">
                  {review.photos.map((path, index) => (
                    <a key={path} href={reviewPhotoUrl(path)} target="_blank" rel="noopener noreferrer">
                      <Image
                        src={reviewPhotoUrl(path)}
                        alt={`Customer photo ${index + 1}`}
                        width={96}
                        height={96}
                        unoptimized
                        className="h-24 w-24 rounded-md object-cover"
                      />
                    </a>
                  ))}
                </div>
              )}

              {replyingId === review.id ? (
                <div className="space-y-2">
                  <Textarea
                    aria-label="Public reply"
                    rows={3}
                    maxLength={REVIEW_LIMITS.reply}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Your reply is shown publicly under the review. Leave empty to remove it."
                  />
                  <div className="flex gap-2">
                    <AdminButton size="sm" disabled={busyId === review.id} onClick={() => saveReply(review.id)}>
                      Save reply
                    </AdminButton>
                    <AdminButton size="sm" variant="outline" onClick={() => setReplyingId(null)}>
                      Cancel
                    </AdminButton>
                  </div>
                </div>
              ) : (
                review.reply && (
                  <p className="whitespace-pre-wrap rounded-md bg-gray-50 p-3 text-sm">
                    <span className="font-medium">Your reply: </span>
                    {review.reply}
                  </p>
                )
              )}

              <div className="flex flex-wrap gap-2 border-t pt-3">
                {review.status !== "approved" && (
                  <AdminButton size="sm" disabled={busyId === review.id} onClick={() => setStatus(review.id, "approved")}>
                    Publish
                  </AdminButton>
                )}
                {review.status !== "rejected" && (
                  <AdminButton size="sm" variant="outline" disabled={busyId === review.id} onClick={() => setStatus(review.id, "rejected")}>
                    {review.status === "approved" ? "Unpublish" : "Reject"}
                  </AdminButton>
                )}
                {replyingId !== review.id && (
                  <AdminButton
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setReplyingId(review.id);
                      setReplyText(review.reply ?? "");
                    }}
                  >
                    {review.reply ? "Edit reply" : "Reply"}
                  </AdminButton>
                )}
                <AdminButton size="sm" variant="ghost" disabled={busyId === review.id} onClick={() => remove(review.id)}>
                  Delete
                </AdminButton>
              </div>
            </li>
          ))}
        </ul>
      )}

      {!loading && reviews.length < total && (
        <AdminButton size="sm" variant="outline" onClick={() => setLimit((n) => n + PAGE)}>
          Show more
        </AdminButton>
      )}
    </div>
  );
}
