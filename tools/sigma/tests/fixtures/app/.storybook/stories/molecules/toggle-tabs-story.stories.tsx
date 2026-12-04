import { ToggleTabs } from "../../../components/molecules/toggle-tabs";

const meta = { title: "Molecules/ToggleTabs", component: ToggleTabs } as const;
export default meta;

export const FirstActive = { args: { tabs: ["one", "two"], active: 0 } };
