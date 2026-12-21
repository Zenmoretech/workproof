import { ImageResponse } from 'next/og';

export const alt = 'WorkProof: Every Job. Every Action. Every Proof.';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** The picture shown when someone shares a link to WorkProof in chat or on social media. */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: 80,
        background: 'linear-gradient(135deg, #0f1c27 0%, #0f1c27 55%, #0a4f6b 100%)',
        color: '#f2f5f9',
        fontFamily: 'sans-serif',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
        <svg width="88" height="88" viewBox="0 0 512 512">
          <rect width="512" height="512" rx="96" fill="#0a6a8f" />
          <path
            d="M148 268l72 72 144-168"
            fill="none"
            stroke="#fff"
            strokeWidth="48"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div style={{ fontSize: 52, fontWeight: 700 }}>WorkProof</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
        <div style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2 }}>
          Every Job. Every Action. Every Proof.
        </div>
        <div style={{ fontSize: 34, color: '#b4c2d0', lineHeight: 1.35 }}>
          Plan jobs, capture photo proof on site, get the customer’s approval and get paid.
        </div>
      </div>
      <div style={{ display: 'flex', gap: 16, fontSize: 26, color: '#5fd3ec' }}>
        For cleaning, maintenance and construction companies · English and Tamil
      </div>
    </div>,
    size,
  );
}
