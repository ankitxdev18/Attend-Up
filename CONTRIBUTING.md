# Contributing to AttendUp

Thank you for contributing to **AttendUp**!

## Local Setup

1. **Clone & Install**
   ```bash
   git clone https://github.com/ankitxdev18/Attend-Up.git
   cd Attend-Up
   npm install
   ```
2. **Start Development Server**
   ```bash
   npx expo start
   ```

## Code Quality Checks

Before opening a pull request, ensure all checks pass with zero errors and zero warnings:

```bash
npx tsc --noEmit
npx eslint . --max-warnings=0
npx expo-doctor
```

## Pull Request Guidelines

- Keep changes focused and well-typed (`TypeScript` strict mode).
- Follow the unified Emerald Liquid Glass design tokens in `src/theme/tokens.ts`.
- Never commit `.env*`, signing keys (`*.keystore`, `*.jks`), or generated `android/` / `ios/` folders.
- Test UI changes on Android (Expo Go or Development/Release build) before submitting.
