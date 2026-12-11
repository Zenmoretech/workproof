import type { Config } from 'tailwindcss';

/** Design tokens live as CSS variables in src/app/globals.css (shadcn/ui convention). */
const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    container: { center: true, padding: '1rem' },
    extend: {
      colors: {
        border: 'hsl(var(--border) / <alpha-value>)',
        input: 'hsl(var(--input) / <alpha-value>)',
        ring: 'hsl(var(--ring) / <alpha-value>)',
        background: 'hsl(var(--background) / <alpha-value>)',
        foreground: 'hsl(var(--foreground) / <alpha-value>)',
        primary: {
          DEFAULT: 'hsl(var(--primary) / <alpha-value>)',
          foreground: 'hsl(var(--primary-foreground) / <alpha-value>)',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary) / <alpha-value>)',
          foreground: 'hsl(var(--secondary-foreground) / <alpha-value>)',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted) / <alpha-value>)',
          foreground: 'hsl(var(--muted-foreground) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent) / <alpha-value>)',
          foreground: 'hsl(var(--accent-foreground) / <alpha-value>)',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive) / <alpha-value>)',
          foreground: 'hsl(var(--destructive-foreground) / <alpha-value>)',
        },
        success: 'hsl(var(--success) / <alpha-value>)',
        warning: 'hsl(var(--warning) / <alpha-value>)',
        card: {
          DEFAULT: 'hsl(var(--card) / <alpha-value>)',
          foreground: 'hsl(var(--card-foreground) / <alpha-value>)',
        },
        ink: {
          DEFAULT: 'hsl(var(--ink) / <alpha-value>)',
          raised: 'hsl(var(--ink-raised) / <alpha-value>)',
          foreground: 'hsl(var(--ink-foreground) / <alpha-value>)',
          muted: 'hsl(var(--ink-muted) / <alpha-value>)',
          accent: 'hsl(var(--ink-accent) / <alpha-value>)',
        },
      },
      boxShadow: {
        // Soft, layered shadows: cards sit on the canvas, overlays lift above it.
        card: '0 1px 2px hsl(213 40% 12% / 0.04), 0 1px 3px hsl(213 40% 12% / 0.05)',
        lift: '0 4px 12px -2px hsl(213 40% 12% / 0.08), 0 2px 4px -2px hsl(213 40% 12% / 0.06)',
        brand: '0 8px 24px -8px hsl(197 87% 30% / 0.45)',
      },
      borderRadius: {
        xl: 'calc(var(--radius) + 4px)',
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      fontFamily: {
        sans: ['var(--font-sans)'],
      },
      spacing: {
        // Minimum touch target for field staff (WCAG 2.2 target size).
        touch: '2.75rem',
      },
    },
  },
  plugins: [],
};

export default config;
