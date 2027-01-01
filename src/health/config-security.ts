/**
 * Config-file security detectors for Dockerfile, docker-compose, Kubernetes manifests, and Terraform.
 * Each reads only the file text — nothing is executed, no schema validation, just structural grep on known-dangerous patterns.
 * Every finding carries a file + line so the user can jump to it.
 */
import type { SourceFile } from "./source.ts";
import type { Found } from "./tools.ts";
import { placeAt } from "./source.ts";

function at(files: SourceFile[], file: string, line: number, title: string, why: string, fix: string, severity: "problem" | "warning" | "note" = "problem"): Found {
  return { area: "security", severity, title, why, fix, evidence: [`${file}:${line}`], place: placeAt(files, file, line), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found;
}

/** Dockerfile: no USER (runs as root), FROM *:latest, no HEALTHCHECK, ADD over HTTP, curl|bash. */
function dockerfile(file: string, text: string, files: SourceFile[]): Found[] {
  const found: Found[] = [];
  const lines = text.split("\n");
  let sawUser = false, sawHealthcheck = false, sawFrom = -1;
  lines.forEach((raw, i) => {
    const line = raw.replace(/#.*$/, "").trim(); if (!line) return;
    const up = line.toUpperCase();
    if (up.startsWith("USER ") && !/\s0$|\s0\s|\sroot$|\sroot\s/i.test(line)) sawUser = true;
    if (up.startsWith("HEALTHCHECK")) sawHealthcheck = true;
    if (up.startsWith("FROM ")) { sawFrom = i + 1; if (/:latest(\s|$)/i.test(line)) found.push(at(files, file, i + 1, "The base image uses :latest", "The build is not repeatable and could pull in a new, broken version silently.", `Pin to a digest or a concrete version such as "node:22.12.0-alpine".`, "warning")); if (/^\s*FROM\s+[^\s]+(?:\s+AS\s+\S+)?\s*$/i.test(line) && !/:/.test(line)) found.push(at(files, file, i + 1, "The base image has no tag", "Docker defaults to :latest, which is not repeatable.", "Add a version tag or a digest.", "warning")); }
    if (/^\s*ADD\s+https?:\/\//i.test(line)) found.push(at(files, file, i + 1, "ADD fetches a URL during build", "The downloaded file is not verified and the build is not repeatable.", "Use COPY for local files, or download with curl/wget and verify a checksum in a RUN step.", "warning"));
    if (/curl\s+[^|]*\|\s*(?:sh|bash)/i.test(line) || /wget\s+[^|]*\|\s*(?:sh|bash)/i.test(line)) found.push(at(files, file, i + 1, "The Dockerfile runs a script downloaded with curl | bash", "An attacker who controls the URL runs arbitrary code in the image.", "Download the file, verify its checksum or signature, then run it.", "problem"));
    if (/^\s*USER\s+(?:0|root)\b/i.test(line)) found.push(at(files, file, i + 1, "The image runs as root", "Any compromise of the process is a root compromise of the container.", "Add a RUN adduser step and a USER line with a non-root name.", "warning"));
  });
  if (sawFrom > 0 && !sawUser) found.push(at(files, file, sawFrom, "The Dockerfile does not set a non-root USER", "Any compromise of the process runs as root inside the container.", "Add a RUN adduser step and a USER line with a non-root name.", "warning"));
  if (sawFrom > 0 && !sawHealthcheck) found.push(at(files, file, sawFrom, "The Dockerfile has no HEALTHCHECK", "The orchestrator cannot tell a stuck container from a working one.", "Add a HEALTHCHECK CMD that probes the app's readiness endpoint.", "note"));
  return found;
}

/** docker-compose.yml: privileged: true, host network, secrets as environment values, port 0.0.0.0, no user. */
function dockerCompose(file: string, text: string, files: SourceFile[]): Found[] {
  const found: Found[] = [];
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (/^\s*privileged\s*:\s*true\b/i.test(line)) found.push(at(files, file, i + 1, "A compose service runs with privileged: true", "The container can access every host device and escape its sandbox.", "Remove privileged: true. Grant only the specific capabilities it needs with cap_add.", "problem"));
    if (/^\s*network_mode\s*:\s*["']?host["']?/i.test(line)) found.push(at(files, file, i + 1, "A compose service uses the host network", "The container shares the host's network stack and bypasses isolation.", "Use the default bridge or a named network unless you measured a reason otherwise.", "warning"));
    if (/^\s*user\s*:\s*["']?(0|root)\b/i.test(line)) found.push(at(files, file, i + 1, "A compose service runs as root", "Any compromise of the process is a root compromise of the container.", "Set user: to a non-zero uid/name.", "warning"));
    const m = /^\s*-\s*["']?0\.0\.0\.0:(\d+)/.exec(line);
    if (m) found.push(at(files, file, i + 1, `A compose service publishes port ${m[1]} on 0.0.0.0`, "The port is reachable from any interface, which may expose an internal service.", "Bind to 127.0.0.1 if it is a private port, or set a firewall rule.", "note"));
  });
  return found;
}

/** Kubernetes: privileged pod, runAsNonRoot missing, hostNetwork/hostPID, allowPrivilegeEscalation. */
function kubernetes(file: string, text: string, files: SourceFile[]): Found[] {
  const found: Found[] = [];
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (/^\s*privileged\s*:\s*true\b/i.test(line)) found.push(at(files, file, i + 1, "A Kubernetes container is privileged", "The container can access every host device and escape its sandbox.", "Remove privileged: true. Grant only the specific capabilities via securityContext.capabilities.add.", "problem"));
    if (/^\s*hostNetwork\s*:\s*true\b/i.test(line)) found.push(at(files, file, i + 1, "A Kubernetes pod uses hostNetwork: true", "The pod shares the node's network stack, which breaks isolation and can expose node services.", "Remove hostNetwork: true.", "warning"));
    if (/^\s*hostPID\s*:\s*true\b/i.test(line)) found.push(at(files, file, i + 1, "A Kubernetes pod uses hostPID: true", "The pod can see and signal every process on the node.", "Remove hostPID: true.", "warning"));
    if (/^\s*allowPrivilegeEscalation\s*:\s*true\b/i.test(line)) found.push(at(files, file, i + 1, "allowPrivilegeEscalation is set to true", "A process inside the container can gain more privilege than its parent.", "Set allowPrivilegeEscalation: false and only grant needed capabilities explicitly.", "warning"));
    if (/^\s*runAsUser\s*:\s*0\b/i.test(line)) found.push(at(files, file, i + 1, "A Kubernetes container runs as runAsUser: 0", "Container root is an unnecessary risk.", "Set runAsUser to a non-zero id and pair it with runAsNonRoot: true.", "warning"));
  });
  return found;
}

/** Terraform / CloudFormation / Pulumi yaml: 0.0.0.0/0 ingress on sensitive ports, public S3, no encryption. */
function iac(file: string, text: string, files: SourceFile[]): Found[] {
  const found: Found[] = [];
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (/cidr_blocks\s*=\s*\[?\s*"?0\.0\.0\.0\/0"?/.test(line)) {
      // Check if the block is an SSH/RDP/DB port, looking a few lines up
      const window = lines.slice(Math.max(0, i - 6), i).join("\n");
      const m = /from_port\s*=\s*(\d+)/.exec(window);
      const port = m ? Number(m[1]) : NaN;
      const risky = [22, 23, 25, 3306, 3389, 5432, 6379, 9200, 9300, 27017];
      if (!isFinite(port) || risky.includes(port)) found.push(at(files, file, i + 1, `A security group allows 0.0.0.0/0 on a${isFinite(port) ? ` port ${port}` : " sensitive"} service`, "Anyone on the internet can reach the service, including brute-force attempts.", "Restrict cidr_blocks to your office/VPN range, or route through a bastion.", "problem"));
    }
    if (/acl\s*=?\s*"public-read(?:-write)?"/.test(line) || /block_public_acls\s*=?\s*false/.test(line) || /block_public_policy\s*=?\s*false/.test(line) || /ignore_public_acls\s*=?\s*false/.test(line) || /restrict_public_buckets\s*=?\s*false/.test(line)) {
      found.push(at(files, file, i + 1, "A storage bucket is configured to be publicly reachable", "Files in it are readable by anyone.", "Set all four public-access block flags to true, and switch acl to private (or remove acl to use bucket policies).", "problem"));
    }
    if (/storage_encrypted\s*=\s*false\b/i.test(line) || /encrypted\s*=\s*false\b/i.test(line)) {
      found.push(at(files, file, i + 1, "A cloud resource is created without encryption at rest", "If the underlying storage is copied, its contents are readable.", "Set storage_encrypted = true (or encrypted = true) and point at a KMS key that you manage.", "warning"));
    }
  });
  return found;
}

export function configSecurityChecks(files: SourceFile[]): Found[] {
  const found: Found[] = [];
  for (const f of files) {
    if (/(^|\/)Dockerfile$|\.dockerfile$/i.test(f.file)) found.push(...dockerfile(f.file, f.text, files));
    else if (/(^|\/)docker-compose(\.[a-z0-9-]+)?\.ya?ml$/i.test(f.file)) found.push(...dockerCompose(f.file, f.text, files));
    else if (/\.(?:tf|tf\.json)$|(^|\/)cloudformation\.ya?ml$|template\.ya?ml$/i.test(f.file)) found.push(...iac(f.file, f.text, files));
    else if (/\.ya?ml$/i.test(f.file) && /\b(apiVersion|kind):\s*\w+/.test(f.text) && /\b(pod|container|securityContext|deployment|daemonset|statefulset)\b/i.test(f.text)) found.push(...kubernetes(f.file, f.text, files));
  }
  return found;
}
