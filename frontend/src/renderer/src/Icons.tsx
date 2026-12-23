import type { ReactNode, SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 18, children, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {children}
    </svg>
  );
}

/** The app logo without its tile: an R drawn as a road ("rasta") that ends at a delivery stop. Full version: build/icon.svg. */
export const LogoMark = () => (
  <svg className="brandMark" viewBox="110 80 310 380" aria-hidden>
    <path d="M164 396V130H270A77 77 0 0 1 270 284H164M264 284L322 355" fill="none" stroke="#34d399" strokeWidth="62" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="350" cy="389" r="50" fill="#f0b429" />
  </svg>
);
export const RouteIcon = (p: IconProps) => <Icon {...p}><circle cx="6" cy="19" r="2.5" /><circle cx="18" cy="5" r="2.5" /><path d="M8.5 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5" /></Icon>;
export const CalendarIcon = (p: IconProps) => <Icon {...p}><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></Icon>;
export const RiskIcon = (p: IconProps) => <Icon {...p}><path d="M12 3.5 20 7v5c0 4.5-3.4 7.8-8 8.9-4.6-1.1-8-4.4-8-8.9V7l8-3.5Z" /><path d="M12 8.5v4M12 15.8v.2" /></Icon>;
export const TruckIcon = (p: IconProps) => <Icon {...p}><path d="M3 6.5h11v9.5H3zM14 10h3.6L21 13.4V16h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></Icon>;
export const ChatIcon = (p: IconProps) => <Icon {...p}><path d="M20.5 12a8 8 0 0 1-11.6 7.1L3.5 20.5l1.4-5.1A8 8 0 1 1 20.5 12Z" /><path d="M8.5 12h.01M12 12h.01M15.5 12h.01" /></Icon>;
export const InfoIcon = (p: IconProps) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.8v.2" /></Icon>;
export const AlertIcon = (p: IconProps) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.3v.2" /></Icon>;
export const CheckIcon = (p: IconProps) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="m8.5 12.2 2.4 2.4 4.6-4.8" /></Icon>;
export const PlayIcon = (p: IconProps) => <Icon {...p}><path d="M8 5.5v13l10.5-6.5L8 5.5Z" /></Icon>;
export const PauseIcon = (p: IconProps) => <Icon {...p}><path d="M8.5 5.5v13M15.5 5.5v13" /></Icon>;
export const StepIcon = (p: IconProps) => <Icon {...p}><path d="M6 5.5v13l9-6.5-9-6.5ZM18 5.5v13" /></Icon>;
export const ReplayIcon = (p: IconProps) => <Icon {...p}><path d="M4 12a8 8 0 1 0 2.3-5.6" /><path d="M4 4.5v4.2h4.2" /></Icon>;
export const CoinIcon = (p: IconProps) => <Icon {...p}><circle cx="12" cy="12" r="8.5" /><path d="M14.8 9.2c-.6-.8-1.6-1.2-2.8-1.2-1.6 0-2.8.8-2.8 2s1.2 1.7 2.8 2c1.6.3 2.8.8 2.8 2s-1.2 2-2.8 2c-1.2 0-2.2-.4-2.8-1.2M12 6.5V8M12 16v1.5" /></Icon>;
export const NodesIcon = (p: IconProps) => <Icon {...p}><circle cx="6" cy="6" r="2.2" /><circle cx="18" cy="6" r="2.2" /><circle cx="12" cy="18" r="2.2" /><path d="M8 7.2 10.8 16M16 7.2 13.2 16M8.2 6h7.6" /></Icon>;
export const ClockIcon = (p: IconProps) => <Icon {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Icon>;
export const PinIcon = (p: IconProps) => <Icon {...p}><path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 0 0-13 0c0 5.4 6.5 11 6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></Icon>;
export const SparkIcon = (p: IconProps) => <Icon {...p}><path d="M12 3.5 13.8 10l6.7 2-6.7 2L12 20.5 10.2 14l-6.7-2 6.7-2L12 3.5Z" /></Icon>;
export const BadgeIcon = (p: IconProps) => <Icon {...p}><path d="m12 3 2.2 1.6 2.7-.1.8 2.6 2.2 1.6-.9 2.6.9 2.6-2.2 1.6-.8 2.6-2.7-.1L12 21l-2.2-1.6-2.7.1-.8-2.6-2.2-1.6.9-2.6-.9-2.6 2.2-1.6.8-2.6 2.7.1L12 3Z" /><path d="m9.2 12 1.9 1.9 3.7-3.8" /></Icon>;
