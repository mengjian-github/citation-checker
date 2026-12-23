import { DocPage, type NativeRouteProps } from "./DocPage";

export default function PrivacyPage(props: NativeRouteProps) {
  return <DocPage {...props} path="/privacy/" closing="Back to the checker" />;
}
