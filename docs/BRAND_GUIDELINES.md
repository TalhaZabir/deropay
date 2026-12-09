# DeroPay Brand & UI Design System (Red & White MFS Theme)

## 1. Logo & Visual Identity
- **App Icon / Mark**: [deropay-mark.svg](file:///c:/Users/pc/Desktop/DeroPay%20(New)/assets/brand/deropay-mark.svg)
  - Original geometric rounded-squircle emblem featuring a stylized architectural **"D" vault-arc** combined with an **internal forward-momentum payment chevron**, symbolizing instant, trustworthy digital value transfer.
- **Horizontal Wordmark**: [deropay-logo.svg](file:///c:/Users/pc/Desktop/DeroPay%20(New)/assets/brand/deropay-logo.svg)
  - Clean two-tone wordmark (`Dero` in deep ink `#18181B`, `Pay` in primary DeroPay Crimson-Red `#E2136E`).

## 2. Color Tokens (bKash-Inspired Red & White Palette)

### Light Mode (Default)
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--dp-primary` | `#E2136E` | Primary brand crimson-red (headers, primary CTAs, active tabs) |
| `--dp-primary-dark` | `#B80D3E` | Hover/pressed states, gradient end-stops |
| `--dp-primary-soft` | `#FDF2F6` | Soft tinted badges, quick-action icon containers |
| `--dp-surface` | `#FFFFFF` | Cards, bottom sheets, app surfaces |
| `--dp-bg` | `#F8F9FB` | App canvas background |
| `--dp-text-primary` | `#18181B` | Headings, monetary amounts |
| `--dp-text-secondary` | `#6B7280` | Labels, timestamps, subtitles |
| `--dp-border` | `#E5E7EB` | Card borders and dividers |
| `--dp-success` | `#059669` | Successful transactions, cash-in credits |
| `--dp-warning` | `#D97706` | Pending, processing, or KYC review alerts |
| `--dp-danger` | `#DC2626` | Failed transactions, fraud alerts, frozen wallets |

### Dark Mode (User-Selectable)
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--dp-primary` | `#F43F7A` | High-contrast accessible red-crimson on dark surfaces |
| `--dp-primary-dark` | `#E2136E` | Gradient start / button accents |
| `--dp-primary-soft` | `#2D121D` | Subtle dark crimson tint for active badges |
| `--dp-surface` | `#16181F` | Elevated cards and sheets |
| `--dp-bg` | `#0C0D12` | App dark canvas |
| `--dp-text-primary` | `#F9FAFB` | High-contrast text & balances |
| `--dp-text-secondary` | `#9CA3AF` | Muted metadata |
| `--dp-border` | `#272A34` | Subtle dark borders |

## 3. Typography & Formatting
- **Primary Font**: `Plus Jakarta Sans` / `Inter` (Latin) + `Noto Sans Bengali` (Bangla `bn` localization).
- **Monetary Values**: Always `font-variant-numeric: tabular-nums` so columns of BDT (`৳`) balances and ledger amounts align cleanly.
- **Default Currency Display**: `৳ 1,250.00` (`BDT`), formatted via `Intl.NumberFormat('en-BD')` / `Intl.NumberFormat('bn-BD')`.
