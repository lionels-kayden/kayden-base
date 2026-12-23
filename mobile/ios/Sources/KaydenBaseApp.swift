import SwiftUI

@main
struct KaydenBaseApp: App {
    var body: some Scene {
        WindowGroup {
            WebViewContainer(
                url: URL(string: "https://kayden-base.vercel.app/dashboard")!
            )
            .ignoresSafeArea(edges: .bottom)
        }
    }
}
