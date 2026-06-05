import { Button } from "@/components/ui/button";

export default function DashboardPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 p-8">
      <h1 className="text-4xl font-bold">Dashboard</h1>
      <p className="text-muted-foreground text-lg">Your leads and insights</p>
      <div className="flex gap-4">
        <Button>Add Lead</Button>
      </div>
    </main>
  );
}
