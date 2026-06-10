import Link from "next/link";

export default function LandingPage() {
  return (
    <main className="min-h-screen bg-background">
      {/* Nav */}
      <nav className="flex items-center justify-between px-6 py-4 max-w-6xl mx-auto">
        <div className="flex items-center gap-2">
          <div className="size-7 rounded-md bg-primary" />
          <span className="text-lg font-bold text-foreground">Leads Agent</span>
        </div>
        <div className="flex items-center gap-4">
          <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
            Sign In
          </Link>
          <Link
            href="/dashboard"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Get Started
          </Link>
        </div>
      </nav>

      {/* Hero */}
      <section className="flex flex-col items-center justify-center px-6 pt-24 pb-16 text-center">
        <div className="inline-flex items-center gap-1.5 rounded-full border bg-accent/50 px-3 py-1 text-xs text-accent-foreground mb-8">
          <span className="size-1.5 rounded-full bg-primary" />
          AI-Powered Lead Intelligence
        </div>
        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-foreground max-w-2xl">
          Discover & engage your{" "}
          <span className="text-primary">ideal leads</span>{" "}
          on autopilot
        </h1>
        <p className="mt-4 text-lg text-muted-foreground max-w-lg">
          Your autonomous lead agent researches companies, finds decision-makers,
          and surfaces high-intent opportunities — so you focus on closing.
        </p>
        <div className="mt-8 flex items-center gap-4">
          <Link
            href="/dashboard"
            className="rounded-lg bg-primary px-6 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors shadow-sm"
          >
            Start Free Trial
          </Link>
          <Link
            href="/dashboard"
            className="rounded-lg border border-input bg-background px-6 py-3 text-sm font-medium text-foreground hover:bg-muted transition-colors"
          >
            Watch Demo
          </Link>
        </div>
      </section>

      {/* Features */}
      <section className="max-w-5xl mx-auto px-6 pb-24">
        <div className="grid sm:grid-cols-3 gap-6">
          {[
            {
              title: "Auto-Discovery",
              desc: "Scans thousands of signals — ads, jobs, funding, tech stacks — to find companies actively scaling.",
            },
            {
              title: "Smart Research",
              desc: "Generates rich dossiers on every lead: business model, tech, growth trajectory, and decision-makers.",
            },
            {
              title: "Intent Scoring",
              desc: "Ranks leads by how ready they are for your service so your pipeline is always full of hot prospects.",
            },
          ].map((f) => (
            <div key={f.title} className="rounded-xl border bg-card p-6">
              <div className="mb-3 size-8 rounded-lg bg-primary/10 flex items-center justify-center">
                <div className="size-3 rounded-sm bg-primary" />
              </div>
              <h3 className="font-semibold text-foreground mb-1">{f.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t py-6">
        <p className="text-center text-xs text-muted-foreground">
          &copy; {new Date().getFullYear()} Leads Agent. All rights reserved.
        </p>
      </footer>
    </main>
  );
}
