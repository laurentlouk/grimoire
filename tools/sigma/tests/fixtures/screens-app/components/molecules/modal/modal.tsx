import type { ReactNode } from "react";

export const Modal = ({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) => (
  <div>
    {title}
    {children}
  </div>
);
