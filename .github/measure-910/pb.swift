import AppKit
let pb = NSPasteboard.general
if CommandLine.arguments.count > 1 { pb.clearContents(); pb.setString("SENTINEL", forType: .string); exit(0) }
let t = pb.string(forType: .string) ?? ""; let h = pb.string(forType: .html) ?? ""
print("  types: \((pb.types ?? []).map { $0.rawValue }.joined(separator: ", "))")
print("  text: \(String(t.prefix(150)).debugDescription)")
print("  length \(t.utf16.count), html \(h.count), token \(h.contains("data-agented-copy")), crlf \(t.unicodeScalars.filter { $0 == "\r" }.count), first \(t.unicodeScalars.first?.value ?? 0)")
