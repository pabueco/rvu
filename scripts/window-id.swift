#!/usr/bin/env swift
// Prints the window number of an app by owner name, for `screencapture -l`. Without a window
// name it finds the app's normal window; with one, the window of that title, at any level
// (the menu bar's panel floats above the others).
import CoreGraphics
import Foundation

let owner = CommandLine.arguments[1].lowercased()
let title = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : nil
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
for window in list where (window[kCGWindowOwnerName as String] as? String)?.lowercased() == owner {
    let matches = title.map { window[kCGWindowName as String] as? String == $0 }
        ?? ((window[kCGWindowLayer as String] as? Int) == 0)
    if matches {
        print(window[kCGWindowNumber as String]!)
        break
    }
}
