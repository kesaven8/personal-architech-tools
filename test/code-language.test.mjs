import assert from 'node:assert/strict';
import test from 'node:test';
import { detectCodeLanguage } from '../src/code-language.mjs';

test('recognizes common code and configuration snippets', () => {
  const snippets = {
    Python: 'def run():\n    return 42',
    JavaScript: 'const run = () => console.log("ok");',
    TypeScript: 'const port: number = 8080;',
    SQL: 'SELECT id\nFROM services;',
    JSON: '{"app": "portal"}',
    YAML: 'services:\n  app:\n    image: node:24',
    Shell: '#!/usr/bin/env bash\necho hello',
    PowerShell: '$items = Get-ChildItem\nWrite-Output $items',
    Terraform: 'resource "aws_s3_bucket" "example" {\n  bucket = "docs"\n}',
    Dockerfile: 'FROM node:24-alpine\nWORKDIR /app',
    HTML: '<div class="note">Hello</div>',
    CSS: '.item { color: red; }',
    XML: '<?xml version="1.0"?><project/>',
    Java: 'class Main { public static void main(String[] args) { System.out.print("hi"); } }',
    'C#': 'using System;\nConsole.WriteLine("hi");',
    Go: 'package main\n\nfunc main() { fmt.Println("hi") }',
    Rust: 'fn main() { println!("hello"); }',
    'C++': '#include <iostream>\nint main() { std::cout << "ok"; }',
    C: '#include <stdio.h>\nint main() { puts("ok"); }',
    PHP: '<?php echo "hello";',
  };
  for (const [language, snippet] of Object.entries(snippets)) assert.equal(detectCodeLanguage(snippet), language, snippet);
});

test('leaves ambiguous and plain text snippets unlabeled', () => {
  for (const snippet of ['', '   ', 'hello world', 'x = 1', 'status: ready']) {
    assert.equal(detectCodeLanguage(snippet), undefined, snippet);
  }
});
