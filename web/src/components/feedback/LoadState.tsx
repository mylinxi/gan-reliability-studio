interface LoadStateProps {
  title: string;
  description: string;
  tone?: "default" | "error";
}

export function LoadState({ title, description, tone = "default" }: LoadStateProps) {
  return (
    <div className={tone === "error" ? "load-state-card is-error" : "load-state-card"}>
      <h4>{title}</h4>
      <p>{description}</p>
    </div>
  );
}
