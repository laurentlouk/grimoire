import { Feed } from "../components/organisms/feed";
import { Pill } from "../components/atoms/pill";

export default function Home() {
  return (
    <div>
      <Feed />
      <Pill label="home" onPress={() => undefined} />
    </div>
  );
}
