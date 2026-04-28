"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { getToken, getUser, type SessionUser } from "@/lib/auth";

type SessionState = {
  isLoading: boolean;
  isAuthenticated: boolean;
  token: string | null;
  user: SessionUser | null;
};

export function useSession(): SessionState {
  const router = useRouter();
  const pathname = usePathname();
  const [isLoading, setIsLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    const tokenValue = getToken();
    const userValue = getUser();

    setToken(tokenValue);
    setUser(userValue);
    setIsLoading(false);

    if (!tokenValue && pathname !== "/login") {
      router.replace("/login");
    }
  }, [pathname, router]);

  return useMemo(
    () => ({
      isLoading,
      isAuthenticated: Boolean(token),
      token,
      user,
    }),
    [isLoading, token, user],
  );
}
