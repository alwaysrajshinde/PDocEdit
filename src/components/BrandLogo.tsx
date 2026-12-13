interface BrandLogoProps {
  size?: number;
  className?: string;
}

export function BrandLogo({ size = 28, className }: BrandLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#1F1B16" stroke="#3A332C" strokeWidth="2" />
      <path
        d="M17 14C17 12.3431 18.3431 11 20 11H36L47 22V50C47 51.6569 45.6569 53 44 53H20C18.3431 53 17 51.6569 17 50V14Z"
        fill="#F7F3EB"
      />
      <path d="M36 11L47 22H39C37.3431 22 36 20.6569 36 19V11Z" fill="#DDD4C6" />
      <rect x="23" y="26" width="14" height="3.2" rx="1.6" fill="#1F1B16" />
      <rect x="23" y="33" width="18" height="3.2" rx="1.6" fill="#9E9488" />
      <rect x="23" y="40" width="11" height="3.2" rx="1.6" fill="#D96B38" />
      <path
        d="M39.5 46.5L49.5 36.5L53 40L43 50L38 51.5L39.5 46.5Z"
        fill="#D96B38"
        stroke="#1F1B16"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
