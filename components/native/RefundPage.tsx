import { DocPage, type NativeRouteProps } from "./DocPage";

export default function RefundPage(props: NativeRouteProps) {
  return <DocPage {...props} path="/refund/" closing="Back to the checker" />;
}
