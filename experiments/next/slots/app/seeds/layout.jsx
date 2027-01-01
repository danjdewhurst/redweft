export default function Layout({ children, tray, sheet }) {
  return <><main>{children}</main><aside aria-label="Tray">{tray}</aside>{sheet}</>;
}
