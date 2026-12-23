import { DocPage, type NativeRouteProps } from "./DocPage";

export default function TermsPage(props: NativeRouteProps) {
  return <DocPage {...props} path="/terms/" closing="Back to the checker" />;
}
