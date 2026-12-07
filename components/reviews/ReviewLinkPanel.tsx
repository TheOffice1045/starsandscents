"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ReviewForm, REVIEW_STATUS_TEXT } from "@/components/reviews/ReviewForm";
import type { OwnReview, ReviewSettings } from "@/lib/review-rules";

interface Props {
  token: string;
  defaultName: string;
  settings: ReviewSettings;
  products: { id: string; title: string; image: string | null }[];
  reviews: Record<string, OwnReview>;
}

// The products on one order, each with its review form.
export function ReviewLinkPanel({ token, defaultName, settings, products, reviews }: Props) {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(
    products.length === 1 && !reviews[products[0].id] ? products[0].id : null
  );

  return (
    <ul className="space-y-4">
      {products.map((product) => {
        const existing = reviews[product.id] ?? null;
        const open = openId === product.id;
        return (
          <li key={product.id} className="rounded-lg border p-4">
            <div className="flex items-center gap-4">
              {product.image && (
                <Image src={product.image} alt="" width={64} height={64} unoptimized className="h-16 w-16 rounded-md object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <h2 className="font-medium">{product.title}</h2>
                {existing && <p className="text-sm text-gray-500">{REVIEW_STATUS_TEXT[existing.status]}</p>}
              </div>
              {!open && (
                <Button variant="outline" size="sm" onClick={() => setOpenId(product.id)}>
                  {existing ? "Edit" : "Review"}
                </Button>
              )}
            </div>
            {open && (
              <div className="mt-4 border-t pt-4">
                <ReviewForm
                  token={token}
                  productId={product.id}
                  defaultName={defaultName}
                  existing={existing}
                  settings={settings}
                  onCancel={() => setOpenId(null)}
                  onSaved={() => {
                    setOpenId(null);
                    router.refresh();
                  }}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function UnsubscribePanel({ token }: { token: string }) {
  const [state, setState] = useState<"ask" | "busy" | "done">("ask");

  const unsubscribe = async () => {
    setState("busy");
    const response = await fetch("/api/reviews/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }).catch(() => null);
    if (response?.ok) {
      setState("done");
    } else {
      toast.error("Something went wrong. Please try again.");
      setState("ask");
    }
  };

  if (state === "done") {
    return <p>Done. We won&apos;t send you any more review requests.</p>;
  }
  return (
    <div className="space-y-4">
      <p>Stop emails asking you to review your orders?</p>
      <Button onClick={unsubscribe} disabled={state === "busy"} className="bg-[#4A332F] text-white hover:bg-[#3a2824]">
        Stop review requests
      </Button>
    </div>
  );
}
