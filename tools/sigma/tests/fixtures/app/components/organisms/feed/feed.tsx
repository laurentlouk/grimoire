import { ToggleTabs } from "../../molecules/toggle-tabs";
import { Pill } from "../../atoms/pill";

export const FeedItem = ({ title }: { title: string }) => (
  <Pill label={title} onPress={() => undefined} />
);

export const Feed = ({ items = [] }: { items?: string[] }) => (
  <div>
    <ToggleTabs tabs={["a", "b"]} active={0} />
    {items.map((item) => (
      <FeedItem key={item} title={item} />
    ))}
  </div>
);
