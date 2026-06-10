"use client";

import { useQuery } from "@tanstack/react-query";
import { env } from "@/constants";
import type { Lead } from "@/types";

async function fetchLeads(): Promise<Lead[]> {
  const res = await fetch(`${env.apiUrl}/api/v1/leads`);
  if (!res.ok) throw new Error("Failed to fetch leads");
  return res.json();
}

export function useLeads() {
  return useQuery<Lead[]>({
    queryKey: ["leads"],
    queryFn: fetchLeads,
  });
}
