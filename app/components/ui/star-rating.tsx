"use client";

import { useId, useState } from "react";
import { Star } from "lucide-react";

interface StarRatingProps {
  value: number;
  onChange?: (rating: number) => void;
  readOnly?: boolean;
  size?: "small" | "medium" | "large";
}

const SIZES = { small: "h-4 w-4", medium: "h-5 w-5", large: "h-7 w-7" };

export function StarRating({ value, onChange, readOnly = false, size = "medium" }: StarRatingProps) {
  const [hover, setHover] = useState(0);
  const group = useId();
  const sizeClass = SIZES[size];

  const star = (filled: boolean) => (
    <Star
      aria-hidden="true"
      className={`${sizeClass} shrink-0 ${filled ? "fill-yellow-400 text-yellow-400" : "fill-gray-200 text-gray-200"}`}
    />
  );

  if (readOnly || !onChange) {
    // Two rows of stars, the filled one clipped, so 4.5 shows as four and a half.
    return (
      <span className="relative inline-flex" role="img" aria-label={`${Number(value.toFixed(1))} out of 5 stars`}>
        <span className="flex">{[1, 2, 3, 4, 5].map((n) => <span key={n}>{star(false)}</span>)}</span>
        <span
          className="absolute inset-y-0 left-0 flex overflow-hidden"
          style={{ width: `${(Math.max(0, Math.min(5, value)) / 5) * 100}%` }}
        >
          {[1, 2, 3, 4, 5].map((n) => <span key={n} className="shrink-0">{star(true)}</span>)}
        </span>
      </span>
    );
  }

  // Native radio buttons, so arrow keys and screen readers work.
  return (
    <span className="inline-flex" role="radiogroup" aria-label="Star rating" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <label
          key={n}
          onMouseEnter={() => setHover(n)}
          className="cursor-pointer rounded px-0.5 focus-within:ring-2 focus-within:ring-[#4A332F]"
        >
          <input
            type="radio"
            name={group}
            value={n}
            checked={value === n}
            onChange={() => onChange(n)}
            className="sr-only"
          />
          <span className="sr-only">{n === 1 ? "1 star" : `${n} stars`}</span>
          {star(n <= (hover || value))}
        </label>
      ))}
    </span>
  );
}
