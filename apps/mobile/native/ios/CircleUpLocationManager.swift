import CoreLocation
import Foundation

/// Reference iOS CoreLocation manager for timed CircleUp background sharing (CU-117).
///
/// Requirements when wired into an Expo prebuild / bare iOS project:
/// - Info.plist includes NSLocationWhenInUseUsageDescription,
///   NSLocationAlwaysAndWhenInUseUsageDescription, and UIBackgroundModes: ["location"].
/// - Forward delegate coordinate updates to LocationService.UpdateLocation until expiresAt
///   is reached or stopTracking() is called from the React Native bridge.
final class CircleUpLocationManager: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var activeSessionId: String?
    private var expiresAt: Date?
    private var onLocation: ((String, CLLocation) -> Void)?

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        manager.distanceFilter = 25
        manager.allowsBackgroundLocationUpdates = true
        manager.pausesLocationUpdatesAutomatically = true
        manager.showsBackgroundLocationIndicator = true
    }

    var isTracking: Bool {
        activeSessionId != nil
    }

    func startTracking(
        sessionId: String,
        expiresAt: Date,
        onLocation: @escaping (String, CLLocation) -> Void
    ) {
        self.activeSessionId = sessionId
        self.expiresAt = expiresAt
        self.onLocation = onLocation
        manager.requestAlwaysAuthorization()
        manager.startUpdatingLocation()
    }

    func stopTracking() {
        manager.stopUpdatingLocation()
        activeSessionId = nil
        expiresAt = nil
        onLocation = nil
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let sessionId = activeSessionId, let expiresAt = expiresAt else {
            return
        }
        if Date() >= expiresAt {
            stopTracking()
            return
        }
        guard let latest = locations.last else { return }
        onLocation?(sessionId, latest)
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // Keep session active and retry on next significant movement.
    }
}
