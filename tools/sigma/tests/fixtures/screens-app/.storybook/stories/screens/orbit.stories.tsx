import { OrbitPane } from "../../../components/organisms/orbit-pane";
import { OrbitHeader } from "../../../components/molecules/orbit-header";

export default { title: "Screens/Orbit", component: OrbitPane };
export const Joinable = { args: {}, render: () => <OrbitHeader /> };
export const Locked = { name: "Locked orbit", args: {} };
