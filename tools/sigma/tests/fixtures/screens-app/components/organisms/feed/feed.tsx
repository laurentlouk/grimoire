export const Feed = ({ items = [] }: { items?: string[] }) => (
  <div>{items.join(",")}</div>
);
