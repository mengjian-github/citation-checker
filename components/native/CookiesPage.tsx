import { DocPage, type NativeRouteProps } from "./DocPage";

export default function CookiesPage(props: NativeRouteProps) {
  return <DocPage {...props} path="/cookies/" closing="Back to the checker" />;
}
