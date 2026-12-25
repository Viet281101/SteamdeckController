import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
  {
    variants: {
      variant: {
        default:
          "border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-primary)]",
        success:
          "border-[var(--state-success)]/40 bg-[var(--state-success)]/15 text-[var(--state-success)]",
        warning:
          "border-[var(--state-warning)]/40 bg-[var(--state-warning)]/15 text-[var(--state-warning)]",
        error:
          "border-[var(--state-error)]/40 bg-[var(--state-error)]/15 text-[var(--state-error)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends
    React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
