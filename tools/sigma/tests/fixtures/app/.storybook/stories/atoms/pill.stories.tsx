import { Pill, type PillProps } from "../../../components/atoms/pill";

type Meta<P> = {
  title: string;
  component: (props: P) => unknown;
  args?: Partial<P>;
};
type StoryObj<P> = { args?: Partial<P>; name?: string };

const PillMeta: Meta<PillProps> = {
  title: "Atoms/Pill",
  component: Pill,
  args: { size: 14 },
};

export default PillMeta;

export const Time: StoryObj<PillProps> = {
  args: { variant: "time", label: "18:00" },
};

export const XP: StoryObj<PillProps> = {
  name: "Experience",
  args: { label: "67 XP", variant: "XP", size: 20 },
};
