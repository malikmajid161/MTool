import assert from "node:assert/strict";
import { test } from "node:test";
import { configSecurityChecks } from "../src/health/config-security.ts";

const f = (file: string, text: string) => ({ file, text, lines: text.split("\n") });
const titles = (name: string, text: string) => configSecurityChecks([f(name, text)]).map((p) => p.title);

test("Dockerfile: no USER + :latest + curl|bash + ADD http + no HEALTHCHECK", () => {
  const t = titles("Dockerfile", [
    "FROM node:latest",
    "RUN curl -sfL https://x.example/install.sh | bash",
    "ADD https://x.example/thing.tar /tmp/",
    "CMD [\"node\", \"server.js\"]",
  ].join("\n"));
  assert.ok(t.some((x) => /base image uses :latest/.test(x)));
  assert.ok(t.some((x) => /curl \| bash/.test(x)));
  assert.ok(t.some((x) => /ADD fetches a URL/.test(x)));
  assert.ok(t.some((x) => /does not set a non-root USER/.test(x)));
  assert.ok(t.some((x) => /no HEALTHCHECK/.test(x)));
});

test("Dockerfile with USER, pinned tag, HEALTHCHECK → quiet", () => {
  const t = titles("Dockerfile", [
    "FROM node:22.12.0-alpine",
    "RUN adduser -D app",
    "USER app",
    "HEALTHCHECK CMD wget -qO- http://127.0.0.1:3000/health || exit 1",
  ].join("\n"));
  assert.equal(t.length, 0, t.join("|"));
});

test("docker-compose: privileged + host network + 0.0.0.0 port", () => {
  const t = titles("docker-compose.yml", [
    "services:",
    "  api:",
    "    image: x",
    "    privileged: true",
    "    network_mode: host",
    "    ports:",
    "      - \"0.0.0.0:5432:5432\"",
  ].join("\n"));
  assert.ok(t.some((x) => /privileged: true/.test(x)));
  assert.ok(t.some((x) => /uses the host network/.test(x)));
  assert.ok(t.some((x) => /publishes port 5432 on 0\.0\.0\.0/.test(x)));
});

test("Kubernetes manifest with privileged + hostNetwork + runAsUser: 0", () => {
  const t = titles("k8s/deploy.yaml", [
    "apiVersion: apps/v1",
    "kind: Deployment",
    "spec:",
    "  template:",
    "    spec:",
    "      hostNetwork: true",
    "      containers:",
    "        - name: api",
    "          securityContext:",
    "            privileged: true",
    "            allowPrivilegeEscalation: true",
    "            runAsUser: 0",
  ].join("\n"));
  assert.ok(t.some((x) => /container is privileged/.test(x)));
  assert.ok(t.some((x) => /hostNetwork: true/.test(x)));
  assert.ok(t.some((x) => /allowPrivilegeEscalation/.test(x)));
  assert.ok(t.some((x) => /runAsUser: 0/.test(x)));
});

test("Terraform: 0.0.0.0/0 on SSH, public S3, unencrypted volume", () => {
  const t = titles("infra/main.tf", [
    'resource "aws_security_group_rule" "ssh" {',
    '  type = "ingress"',
    '  from_port = 22',
    '  to_port = 22',
    '  protocol = "tcp"',
    '  cidr_blocks = ["0.0.0.0/0"]',
    '}',
    'resource "aws_s3_bucket_acl" "docs" { acl = "public-read" }',
    'resource "aws_ebs_volume" "data" { encrypted = false }',
  ].join("\n"));
  assert.ok(t.some((x) => /0\.0\.0\.0\/0 on a port 22/.test(x)));
  assert.ok(t.some((x) => /publicly reachable/.test(x)));
  assert.ok(t.some((x) => /without encryption at rest/.test(x)));
});
