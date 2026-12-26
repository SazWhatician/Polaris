"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Layers, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { SiteHeader } from "@/components/site-header";
import { HowToUse } from "@/components/ui/how-to-use";
import { PageHeader } from "@/components/ui/page-header";
import { TelemetryRibbon } from "@/components/ui/telemetry-ribbon";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { KnowledgeGraphViewer } from "@/components/knowledge-graph-viewer";
import { useAuth } from "@/lib/auth-context";
import { fetchLatestGraph, extractKnowledgeGraph, type KnowledgeGraph } from "@/lib/api/graph";
import { useGsapEntrance } from "@/lib/use-animation-system";

export default function GraphPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [graph, setGraph] = useState<KnowledgeGraph | null>(null);
  const [fetching, setFetching] = useState(true);
  const [extracting, setExtracting] = useState(false);

  const containerRef = useGsapEntrance(".gsap-graph", 0.05);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const loadGraph = async () => {
    setFetching(true);
    try {
      const data = await fetchLatestGraph();
      setGraph(data);
    } catch (err) {
      toast.error("Failed to load Knowledge Graph", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    if (user) void loadGraph();
  }, [user]);

  const handleReExtract = async () => {
    setExtracting(true);
    try {
      await extractKnowledgeGraph();
      toast.success("Knowledge Graph Updated!");
      await loadGraph();
    } catch (err) {
      toast.error("Extraction failed", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setExtracting(false);
    }
  };

  if (loading || !user) return null;

  return (
    <div className="min-h-screen pb-32 pt-14 text-foreground selection:bg-primary/30 selection:text-foreground sm:pt-16">
      <SiteHeader />

      <main
        ref={containerRef}
        className="mx-auto max-w-[1360px] space-y-5 px-4 py-6 sm:px-6 lg:px-8"
      >
        {/* Editorial Masthead */}
        <div className="gsap-graph">
          <PageHeader
            category="Knowledge Graph"
            title="Concept Topology"
            description="Inspect concept nodes, prerequisite dependencies, and topic clusters extracted directly from your indexed notes."
            icon={Layers}
            badgeText="Graph Engine"
            actions={
              <Button
                variant="outline"
                size="sm"
                data-agent-target="graph-reextract-btn"
                onClick={handleReExtract}
                disabled={extracting}
                className="h-9 gap-1.5 rounded-lg border-border/80 px-3.5 text-xs font-semibold"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${extracting ? "animate-spin text-primary" : ""}`}
                />
                <span>{extracting ? "Extracting..." : "Re-Extract Graph"}</span>
              </Button>
            }
          />
        </div>

        <HowToUse
          id="graph"
          className="gsap-graph"
          steps={[
            {
              title: "Ingest course documents",
              description: "Upload PDFs or lecture notes in Ingest so concepts can be extracted.",
            },
            {
              title: "Extract & inspect clusters",
              description: "Click Re-Extract Graph to map prerequisites and related topic groups.",
            },
            {
              title: "Jump straight to study",
              description: "Select any node to ask grounded questions or check gaps on that topic.",
            },
          ]}
        />

        {/* Hairline Telemetry Strip */}
        <TelemetryRibbon
          className="gsap-graph"
          items={[
            {
              label: "Concepts",
              value: graph ? graph.nodes.length : 0,
              hint: "active nodes",
              tone: "primary",
            },
            {
              label: "Prerequisites",
              value: graph ? graph.edges.length : 0,
              hint: "directed links",
              tone: "emerald",
            },
            {
              label: "Clusters",
              value: graph ? graph.clusters.length : 0,
              hint: "topic groups",
            },
          ]}
        />

        {/* Knowledge Graph Viewer Canvas */}
        <div className="gsap-graph space-y-4">
          {fetching ? (
            <Card className="flex items-center justify-center gap-3 rounded-2xl border-border/80 bg-card/90 p-12 text-center text-xs text-muted-foreground">
              <RefreshCw className="h-5 w-5 animate-spin text-primary" />
              <span>Constructing Knowledge Graph Visualization...</span>
            </Card>
          ) : graph ? (
            <div className="sleek-bezel overflow-hidden rounded-3xl border border-border/80 bg-card/75 shadow-2xl backdrop-blur-2xl">
              <KnowledgeGraphViewer graph={graph} />
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
