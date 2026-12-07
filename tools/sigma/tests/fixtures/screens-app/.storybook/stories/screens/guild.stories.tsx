import { GuildPane } from "../../../components/organisms/guild-pane";
import { GuildHeader } from "../../../components/molecules/guild-header";

export default { title: "Screens/Guild", component: GuildPane };
export const Joinable = { args: {}, render: () => <GuildHeader /> };
export const Locked = { name: "Locked guild", args: {} };
