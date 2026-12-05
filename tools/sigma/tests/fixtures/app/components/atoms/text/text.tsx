import type { ReactNode } from "react";

export type TextProps = {
  children: ReactNode;
  className?: string;
};

export const Text = ({ children, className }: TextProps) => (
  <span className={className}>{children}</span>
);
