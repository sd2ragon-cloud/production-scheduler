import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import NavBar from "./components/NavBar";
import { ProcessProvider } from "./components/ProcessContext";
import { AuthProvider } from "./components/AuthContext";

// 글꼴은 프로젝트 안의 파일을 쓴다(빌드 때 Google Fonts를 받지 않음 — 회사 방화벽이 막아 빌드가 실패함).
const geistSans = localFont({
  src: "./fonts/Geist-Variable.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
});

const geistMono = localFont({
  src: "./fonts/GeistMono-Variable.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "생산 스케줄링 시스템",
  description: "인쇄 생산 스케줄 자동화",
};

// 크롬/OS 다크모드가 화면을 자동으로 어둡게 바꾸지 못하게 라이트로 고정(글자색이 흐려지는 문제 방지).
export const viewport: Viewport = {
  colorScheme: "only light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ko"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-gray-50">
        <AuthProvider>
          <ProcessProvider>
            <NavBar />
            <main className="w-full px-10 py-3 flex-1">
              {children}
            </main>
          </ProcessProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
