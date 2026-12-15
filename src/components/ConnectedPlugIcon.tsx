import React from 'react';

export const ConnectedPlugIcon: React.FC<{ className?: string }> = ({
  className = 'h-3.5 w-3.5',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={className}
  >
    <path
      d="M3 21L7.5 16.5"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
    <path
      d="M7.5 9.5L14.5 16.5A4.95 4.95 0 1 1 7.5 9.5Z"
      fill="currentColor"
    />
    <path
      d="M16.5 14.5L9.5 7.5A4.95 4.95 0 1 1 16.5 14.5Z"
      fill="currentColor"
    />
    <path
      d="M16.5 7.5L21 3"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);
