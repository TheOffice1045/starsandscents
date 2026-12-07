"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { format } from "date-fns";
import { BadgeCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { StarRating } from "@/app/components/ui/star-rating";
import { ReviewForm, REVIEW_STATUS_TEXT } from "@/components/reviews/ReviewForm";
import { useAuth } from "@/contexts/auth-context";
import { reviewPhotoUrl, type OwnReview, type PublicReview, type ReviewSettings } from "@/lib/review-rules";
import type { RatingStat } from "@/lib/hooks/useRatingStats";
import { DEFAULT_STORE_NAME } from "@/config/site";

type Eligibility =
  | { eligible: false }
  | { eligible: true; token: string; defaultName: string; review: OwnReview | null };

export function ProductReviews({ productId, rating }: { productId: string; rating?: RatingStat }) {
  const { session } = useAuth();
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [settings, setSettings] = useState<ReviewSettings | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [writing, setWriting] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);

  const loadPage = useCallback(
    async (next: number) => {
      setLoading(true);
      setFailed(false);
      try {
        const response = await fetch(`/api/reviews?productId=${productId}&page=${next}`);
        if (!response.ok) throw new Error();
        const data = await response.json();
        setSettings(data.settings);
        setTotal(data.total);
        setReviews((current) => (next === 0 ? data.reviews : [...current, ...data.reviews]));
        setPage(next);
      } catch {
        setFailed(true);
      } finally {
        setLoading(false);
      }
    },
    [productId]
  );

  const checkEligibility = useCallback(async () => {
    if (!session) {
      setEligibility(null);
      return;
    }
    const response = await fetch(`/api/reviews/eligibility?productId=${productId}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    }).catch(() => null);
    setEligibility(response?.ok ? await response.json() : { eligible: false });
  }, [productId, session]);

  useEffect(() => {
    loadPage(0);
  }, [loadPage]);

  useEffect(() => {
    checkEligibility();
  }, [checkEligibility]);

  const own = eligibility?.eligible ? eligibility.review : null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-4">
        <h3 className="text-xl font-medium">Customer Reviews</h3>
        {settings?.starRatingsEnabled && rating && (
          <span className="flex items-center gap-2 text-sm text-gray-600">
            <StarRating value={rating.average} readOnly />
            {rating.average.toFixed(1)} out of 5
          </span>
        )}
      </div>

      <div className="space-y-6">
        {reviews.map((review) => (
          <article key={review.id} className="border-b pb-6">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{review.name}</span>
                <span className="flex items-center gap-1 text-xs text-green-700">
                  <BadgeCheck className="h-4 w-4" aria-hidden="true" />
                  Verified buyer
                </span>
              </div>
              <time className="text-sm text-gray-500">{format(new Date(review.createdAt), "MMM d, yyyy")}</time>
            </div>
            {settings?.starRatingsEnabled && review.rating && <StarRating value={review.rating} readOnly size="small" />}
            {review.title && <h4 className="mt-1 font-medium">{review.title}</h4>}
            <p className="mt-1 whitespace-pre-line break-words text-gray-700">{review.body}</p>
            {review.photos.length > 0 && (
              <ul className="mt-3 flex gap-2">
                {review.photos.map((path, index) => (
                  <li key={path}>
                    <button type="button" onClick={() => setPhoto(reviewPhotoUrl(path))}>
                      <Image
                        src={reviewPhotoUrl(path)}
                        alt={`Photo ${index + 1} from ${review.name}`}
                        width={80}
                        height={80}
                        unoptimized
                        className="h-20 w-20 rounded-md object-cover"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {review.reply && (
              <div className="mt-3 rounded-md border-l-4 border-[#4A332F] bg-gray-50 p-3">
                <p className="text-sm font-medium">Reply from {DEFAULT_STORE_NAME}</p>
                <p className="mt-1 whitespace-pre-line break-words text-sm text-gray-700">{review.reply}</p>
              </div>
            )}
          </article>
        ))}

        {loading && <p className="text-gray-500">Loading reviews...</p>}
        {failed && (
          <p className="text-gray-500">
            Reviews could not be loaded.{" "}
            <button type="button" className="underline" onClick={() => loadPage(0)}>
              Try again
            </button>
          </p>
        )}
        {!loading && !failed && reviews.length === 0 && <p className="text-gray-500">No reviews yet.</p>}
        {!loading && reviews.length < total && (
          <Button variant="outline" onClick={() => loadPage(page + 1)}>
            Show more reviews
          </Button>
        )}
      </div>

      {settings && (
        <div className="rounded-lg bg-gray-50 p-6">
          {eligibility?.eligible ? (
            writing ? (
              <>
                <h4 className="mb-4 text-lg font-medium">{own ? "Edit your review" : "Write a review"}</h4>
                <ReviewForm
                  token={eligibility.token}
                  productId={productId}
                  defaultName={eligibility.defaultName}
                  existing={own}
                  settings={settings}
                  onCancel={() => setWriting(false)}
                  onSaved={() => {
                    setWriting(false);
                    checkEligibility();
                    loadPage(0);
                  }}
                />
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p>{own ? REVIEW_STATUS_TEXT[own.status] : "You bought this. Tell others what you think."}</p>
                <Button className="bg-[#4A332F] text-white hover:bg-[#3a2824]" onClick={() => setWriting(true)}>
                  {own ? "Edit your review" : "Write a review"}
                </Button>
              </div>
            )
          ) : (
            <p className="text-sm text-gray-600">
              Reviews come from verified buyers. Bought this? Use the link in your review email
              {session ? "." : (
                <>
                  , or <Link href="/signin" className="underline">sign in</Link>.
                </>
              )}
            </p>
          )}
        </div>
      )}

      <Dialog open={!!photo} onOpenChange={(open) => !open && setPhoto(null)}>
        <DialogContent className="max-w-3xl">
          <DialogTitle className="sr-only">Customer photo</DialogTitle>
          {photo && (
            <Image src={photo} alt="Customer photo" width={1600} height={1600} unoptimized className="max-h-[75vh] w-full object-contain" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
