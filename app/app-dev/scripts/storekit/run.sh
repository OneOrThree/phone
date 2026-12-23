#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp Cattus.storekit StoreTests.swift "$work/"
cd "$work"
cat > Host.swift <<'SWIFT'
import SwiftUI
@main
struct Host: App {
    var body: some Scene {
        WindowGroup { Text("Cattus · StoreKit") }
    }
}
SWIFT
ruby -rxcodeproj <<'RUBY'
p = Xcodeproj::Project.new("LocalStore.xcodeproj")
host = p.new_target(:application, "Host", :ios, "17.0")
host.add_file_references([p.main_group.new_file("Host.swift")])
host.build_configurations.each do |c|
  c.build_settings.update("INFOPLIST_KEY_UIApplicationSceneManifest_Generation"=>"YES",
    "INFOPLIST_KEY_UILaunchScreen_Generation"=>"YES",
    "PRODUCT_BUNDLE_IDENTIFIER"=>"com.oneorthree.gromo.localstore",
    "SWIFT_VERSION"=>"5.0", "GENERATE_INFOPLIST_FILE"=>"YES")
end
t = p.new_target(:unit_test_bundle, "LocalStore", :ios, "17.0")
t.add_dependency(host)
t.add_file_references([p.main_group.new_file("StoreTests.swift")])
t.resources_build_phase.add_file_reference(p.main_group.new_file("Cattus.storekit"))
t.build_configurations.each do |c|
  c.build_settings.update("TEST_HOST"=>"$(BUILT_PRODUCTS_DIR)/Host.app/Host","BUNDLE_LOADER"=>"$(TEST_HOST)",
    "PRODUCT_BUNDLE_IDENTIFIER"=>"com.oneorthree.gromo.localstore.tests",
    "SWIFT_VERSION"=>"5.0", "GENERATE_INFOPLIST_FILE"=>"YES")
end
p.save
scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(host)
scheme.set_launch_target(host)
scheme.add_build_target(t)
scheme.add_test_target(t)
scheme.save_as(p.path,"LocalStore")
RUBY
xcodebuild -project LocalStore.xcodeproj -scheme LocalStore -destination "platform=iOS Simulator,id=${1:?simulator UDID}" -derivedDataPath "$work/build" -parallel-testing-enabled NO -enableCodeCoverage NO -test-timeouts-enabled YES -default-test-execution-time-allowance 60 test
