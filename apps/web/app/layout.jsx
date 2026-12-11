import "../../../packages/shared/theme.css";
import "./messenger.css";
export const metadata = { title: "CircleUp" };
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
