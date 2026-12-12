import { useLocalSearchParams } from "expo-router";
import Mobile from "../../screen";
export default function Join() {
  const { token } = useLocalSearchParams();
  return <Mobile invite={token} />;
}
