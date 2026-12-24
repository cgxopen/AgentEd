// Throwaway for #627: clicks, a drag and a double click as the system posts them.
// usage: mouse drag x1 y1 x2 y2 | mouse click x y | mouse double x y   (global points, top left origin)
import CoreGraphics
import Foundation

let args = CommandLine.arguments

func post(_ type: CGEventType, _ point: CGPoint, clicks: Int64 = 1, flags: CGEventFlags = []) {
  guard let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left) else {
    print("no event"); exit(1)
  }
  event.setIntegerValueField(.mouseEventClickState, value: clicks)
  if !flags.isEmpty { event.flags = flags }
  event.post(tap: .cghidEventTap)
}

func point(_ i: Int) -> CGPoint { CGPoint(x: Double(args[i])!, y: Double(args[i + 1])!) }

if args.count >= 6 && args[1] == "drag" {
  let a = point(2), b = point(4)
  post(.mouseMoved, a); usleep(300_000)
  post(.leftMouseDown, a); usleep(300_000)
  for step in 1...30 {
    let t = Double(step) / 30
    post(.leftMouseDragged, CGPoint(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t)); usleep(20_000)
  }
  usleep(200_000); post(.leftMouseUp, b)
  print("dragged")
} else if args.count >= 4 && args[1] == "click" {
  let a = point(2)
  post(.mouseMoved, a); usleep(300_000)
  post(.leftMouseDown, a); usleep(60_000); post(.leftMouseUp, a)
  print("clicked")
} else if args.count >= 5 && args[1] == "click-mod" {
  let a = point(2)
  var flags: CGEventFlags = []
  if args[4].contains("ctrl") { flags.insert(.maskControl) }
  if args[4].contains("cmd") { flags.insert(.maskCommand) }
  post(.mouseMoved, a); usleep(300_000)
  post(.leftMouseDown, a, flags: flags); usleep(60_000); post(.leftMouseUp, a, flags: flags)
  print("clicked with \(args[4])")
} else if args.count >= 4 && args[1] == "double" {
  let a = point(2)
  post(.mouseMoved, a); usleep(300_000)
  post(.leftMouseDown, a, clicks: 1); usleep(40_000); post(.leftMouseUp, a, clicks: 1); usleep(90_000)
  post(.leftMouseDown, a, clicks: 2); usleep(40_000); post(.leftMouseUp, a, clicks: 2)
  print("double clicked")
} else {
  print("usage: drag x1 y1 x2 y2 | double x y"); exit(2)
}
