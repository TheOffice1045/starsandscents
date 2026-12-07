import type { Metadata } from "next";
import { createServiceClient } from "@/lib/supabase/admin";
import { readReviewToken } from "@/lib/review-token";
import { getOwnReviews, getReviewableOrder, getReviewSettings } from "@/lib/reviews-server";
import { publicName } from "@/lib/review-rules";
import { ReviewLinkPanel, UnsubscribePanel } from "@/components/reviews/ReviewLinkPanel";

export const dynamic = "force-dynamic";

// The URL is a private key: keep it out of search engines and referrer headers.
export const metadata: Metadata = {
  title: "Review your order",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="container mx-auto max-w-2xl px-4 py-16">
      <h1 className="mb-6 text-3xl font-bold">{title}</h1>
      {children}
    </div>
  );
}

export default async function ReviewLinkPage({
  params,
  searchParams,
}: {
  params: { token: string };
  searchParams: { unsubscribe?: string };
}) {
  const orderId = readReviewToken(params.token);
  if (!orderId) {
    return (
      <Shell title="This link has expired">
        <p>Review links work for 90 days. Contact us if you still want to leave a review.</p>
      </Shell>
    );
  }

  if (searchParams.unsubscribe) {
    return (
      <Shell title="Review requests">
        <UnsubscribePanel token={params.token} />
      </Shell>
    );
  }

  const db = createServiceClient();
  const settings = await getReviewSettings(db);
  const order = settings.reviewsEnabled ? await getReviewableOrder(db, orderId) : null;
  if (!order) {
    return (
      <Shell title="Nothing to review right now">
        <p>This order can&apos;t be reviewed at the moment. Contact us if you think that&apos;s a mistake.</p>
      </Shell>
    );
  }

  const reviews = await getOwnReviews(db, order.email, order.products.map((p) => p.id));

  return (
    <Shell title="Review your order">
      <p className="mb-6 text-gray-600">Order {order.orderNumber}. Reviews appear on the product page once approved.</p>
      <ReviewLinkPanel
        token={params.token}
        defaultName={publicName(order.customerName)}
        settings={settings}
        products={order.products}
        reviews={reviews}
      />
    </Shell>
  );
}
