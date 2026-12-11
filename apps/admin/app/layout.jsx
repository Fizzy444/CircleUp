import "../../../packages/shared/theme.css";
export const metadata = { title: "CircleUp Admin" };
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
