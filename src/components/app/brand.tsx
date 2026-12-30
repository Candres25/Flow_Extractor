/** Marca de la aplicación: public/logo.png, origen también de electron/icon.ico. */
export function BrandMark({ className }: { className?: string }) {
  return <img src="/logo.png" alt="" className={className} />;
}

export const APP_NAME = "Flow Extractor V0.1";
