import Capacitor
import MapKit

/// Apple Maps, for when Google isn't working: finding places, and a picture of the map. Free, and needs no key.
/// The web side is src/api/appleMaps.ts.
@objc(AppleMapsPlugin)
class AppleMapsPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "AppleMapsPlugin"
    let jsName = "AppleMaps"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(#selector(search(_:)), returnType: .promise),
        CAPPluginMethod(#selector(snapshot(_:)), returnType: .promise),
    ]

    private struct Query {
        let name: String
        let search: MKLocalSearch
    }

    private func nearest(_ center: CLLocationCoordinate2D, _ radius: Double, _ kinds: [MKPointOfInterestCategory]) -> MKLocalSearch {
        let request = MKLocalPointsOfInterestRequest(center: center, radius: radius)
        request.pointOfInterestFilter = MKPointOfInterestFilter(including: kinds)
        return MKLocalSearch(request: request)
    }

    private func text(_ query: String, _ center: CLLocationCoordinate2D, _ radius: Double) -> MKLocalSearch {
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = query
        request.resultTypes = .pointOfInterest
        request.region = MKCoordinateRegion(center: center, latitudinalMeters: radius * 2, longitudinalMeters: radius * 2)
        return MKLocalSearch(request: request)
    }

    /// Everything to eat around a spot. Each search gives the 50 nearest, so restaurants are also searched a bit further out.
    @objc func search(_ call: CAPPluginCall) {
        guard let lat = call.getDouble("lat"), let lon = call.getDouble("lon") else { return call.reject("lat and lon are needed") }
        let radius = call.getDouble("radiusMeters") ?? 3000
        let center = CLLocationCoordinate2D(latitude: lat, longitude: lon)
        guard CLLocationCoordinate2DIsValid(center) else { return call.reject("not a place on earth") }
        let north = 800.0 / 111_195, east = north / max(0.01, cos(lat * .pi / 180))
        let around = [(north, 0.0), (-north, 0), (0, east), (0, -east)].map { CLLocationCoordinate2D(latitude: lat + $0.0, longitude: lon + $0.1) }

        Task { @MainActor in
            var queries = [
                Query(name: "restaurant", search: self.nearest(center, radius, [.restaurant])),
                Query(name: "cafe", search: self.nearest(center, radius, [.cafe, .bakery])),
                Query(name: "pub", search: self.nearest(center, radius, [.nightlife, .brewery, .winery])),
                Query(name: "fast_food", search: self.text("fast food", center, radius)),
                Query(name: "food_court", search: self.text("food court", center, radius)),
                Query(name: "food_court", search: self.text("hawker centre", center, radius)),
            ]
            queries += around.filter(CLLocationCoordinate2DIsValid).map { Query(name: "restaurant", search: self.nearest($0, radius, [.restaurant])) }

            // All at once. One that finds nothing counts as an error at Apple, so only all of them failing is a failure.
            let running = queries.map { query in Task { @MainActor in (query.name, try await query.search.start().mapItems) } }
            var places: [JSObject] = []
            var failure: Error?
            for task in running {
                switch await task.result {
                case .success(let (name, items)): places += items.compactMap { self.describe($0, foundAs: name) }
                case .failure(let error): failure = error
                }
            }
            if places.isEmpty, let failure { return call.reject("Apple Maps: \(failure.localizedDescription)") }
            call.resolve(["places": places])
        }
    }

    private func describe(_ item: MKMapItem, foundAs: String) -> JSObject? {
        guard let name = item.name else { return nil }
        let at = item.placemark.coordinate
        var place: JSObject = ["name": name, "lat": at.latitude, "lon": at.longitude, "foundAs": foundAs]
        switch item.pointOfInterestCategory {
        case .some(.restaurant): place["category"] = "restaurant"
        case .some(.cafe), .some(.bakery): place["category"] = "cafe"
        case .some(.nightlife), .some(.brewery), .some(.winery): place["category"] = "pub"
        default: break
        }
        if let address = item.placemark.title { place["address"] = address }
        return place
    }

    /// A picture of the map, and where in it each point is.
    @objc func snapshot(_ call: CAPPluginCall) {
        let points = (call.getArray("points", JSObject.self) ?? []).compactMap { p -> CLLocationCoordinate2D? in
            guard let lat = p["lat"] as? Double, let lon = p["lon"] as? Double else { return nil }
            let at = CLLocationCoordinate2D(latitude: lat, longitude: lon)
            return CLLocationCoordinate2DIsValid(at) ? at : nil
        }
        guard let first = points.first, points.count == call.getArray("points")?.count else { return call.reject("points are needed") }
        let size = CGSize(width: min(max(call.getDouble("width") ?? 360, 100), 1400), height: min(max(call.getDouble("height") ?? 320, 100), 1400))
        let zoom = min(max(call.getDouble("zoom") ?? 1, 0.1), 40)

        Task { @MainActor in
            // Zoomed in, the first point is the middle; otherwise everything fits.
            var box = MKMapRect.null
            for p in points { box = box.union(MKMapRect(origin: MKMapPoint(p), size: MKMapSize(width: 0, height: 0))) }
            let room = 300 * MKMapPointsPerMeterAtLatitude(first.latitude)
            let wide = max(box.width * 1.25, room) / zoom, high = max(box.height * 1.35, room) / zoom
            let middle = zoom > 1 ? MKMapPoint(first) : MKMapPoint(x: box.midX, y: box.midY)

            let options = MKMapSnapshotter.Options()
            options.mapRect = MKMapRect(x: middle.x - wide / 2, y: middle.y - high / 2, width: wide, height: high)
            options.size = size
            options.traitCollection = UITraitCollection(userInterfaceStyle: .light)
            do {
                let picture = try await MKMapSnapshotter(options: options).start()
                guard let jpeg = picture.image.jpegData(compressionQuality: 0.85) else { return call.reject("no picture") }
                let spots: [JSObject] = points.map { let at = picture.point(for: $0); return ["x": Double(at.x), "y": Double(at.y)] }
                call.resolve(["image": "data:image/jpeg;base64," + jpeg.base64EncodedString(), "spots": spots])
            } catch {
                call.reject("Apple Maps: \(error.localizedDescription)")
            }
        }
    }
}
