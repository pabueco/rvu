#!/usr/bin/env swift
// Prints the window number of an app by owner name, for `screencapture -l`.
import CoreGraphics
import Foundation

let name = CommandLine.arguments[1].lowercased()
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
for window in list where (window[kCGWindowOwnerName as String] as? String)?.lowercased() == name
    && (window[kCGWindowLayer as String] as? Int) == 0 {
    print(window[kCGWindowNumber as String]!)
    break
}
