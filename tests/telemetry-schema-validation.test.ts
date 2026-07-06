/**
 * Telemetry Schema Validation Test
 *
 * Validates that queries constructed from the condensed telemetry schema
 * are valid against the full DIMO Telemetry schema.
 */

import { describe, it, expect } from "bun:test";
import { buildSchema, parse, validate, type GraphQLSchema } from "graphql";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

// Load schemas
const fullSchemaSDL = readFileSync(join(ROOT, "dimo-telemetry-schema.graphql"), "utf-8");
const fullSchema = buildSchema(fullSchemaSDL);

// ══════════════════════════════════════════════════════════════════════════════
// 10 Core Test Queries Derived from Condensed Telemetry Schema
// ══════════════════════════════════════════════════════════════════════════════

const testQueries = [
  // 1. signalsLatest - Basic vehicle status (condensed line 155)
  {
    name: "1. Latest signals - speed and battery SOC",
    query: `
      query LatestSignals($tokenId: Int!) {
        signalsLatest(tokenId: $tokenId) {
          lastSeen
          speed { timestamp value }
          powertrainTractionBatteryStateOfChargeCurrent { timestamp value }
        }
      }
    `,
  },

  // 2. signals - Time series aggregation (condensed line 156)
  {
    name: "2. Time series - hourly speed average",
    query: `
      query TimeSeries($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "1h", from: $from, to: $to) {
          timestamp
          speed(agg: AVG)
        }
      }
    `,
  },

  // 3. availableSignals + dataSummary (condensed line 157)
  {
    name: "3. Available signals and data summary",
    query: `
      query DataOverview($tokenId: Int!) {
        availableSignals(tokenId: $tokenId)
        dataSummary(tokenId: $tokenId) {
          numberOfSignals
          firstSeen
          lastSeen
          availableSignals
          signalDataSummary {
            name
            numberOfSignals
            firstSeen
            lastSeen
          }
        }
      }
    `,
  },

  // 4. segments - Trip detection (condensed line 158)
  {
    name: "4. Trip segments with frequency analysis",
    query: `
      query TripSegments($tokenId: Int!, $from: Time!, $to: Time!) {
        segments(
          tokenId: $tokenId
          from: $from
          to: $to
          mechanism: frequencyAnalysis
          config: { minIdleSeconds: 300, minSegmentDurationSeconds: 240 }
        ) {
          startTime
          endTime
          durationSeconds
          isOngoing
          startedBeforeRange
        }
      }
    `,
  },

  // 5. vinVCLatest - VIN credential (condensed line 159)
  {
    name: "5. VIN verifiable credential",
    query: `
      query VINCredential($tokenId: Int!) {
        vinVCLatest(tokenId: $tokenId) {
          vehicleTokenId
          vin
          recordedBy
          recordedAt
          countryCode
          vehicleContractAddress
          validFrom
          validTo
          rawVC
        }
      }
    `,
  },

  // 6. Location signals - coordinates and heading
  {
    name: "6. Location signals with coordinates",
    query: `
      query LocationData($tokenId: Int!) {
        signalsLatest(tokenId: $tokenId) {
          currentLocationLatitude { timestamp value }
          currentLocationLongitude { timestamp value }
          currentLocationAltitude { timestamp value }
          currentLocationHeading { timestamp value }
          currentLocationCoordinates { timestamp value { latitude longitude hdop } }
          currentLocationApproximateLatitude { timestamp value }
          currentLocationApproximateLongitude { timestamp value }
          currentLocationIsRedacted { timestamp value }
        }
      }
    `,
  },

  // 7. EV/Battery signals - charging and battery state
  {
    name: "7. EV battery and charging signals",
    query: `
      query EVBatteryStatus($tokenId: Int!) {
        signalsLatest(tokenId: $tokenId) {
          powertrainTractionBatteryStateOfChargeCurrent { timestamp value }
          powertrainTractionBatteryStateOfChargeCurrentEnergy { timestamp value }
          powertrainTractionBatteryStateOfHealth { timestamp value }
          powertrainTractionBatteryGrossCapacity { timestamp value }
          powertrainTractionBatteryCurrentVoltage { timestamp value }
          powertrainTractionBatteryCurrentPower { timestamp value }
          powertrainTractionBatteryTemperatureAverage { timestamp value }
          powertrainTractionBatteryRange { timestamp value }
          powertrainTractionBatteryChargingIsCharging { timestamp value }
          powertrainTractionBatteryChargingIsChargingCableConnected { timestamp value }
          powertrainTractionBatteryChargingPower { timestamp value }
          powertrainTractionBatteryChargingChargeLimit { timestamp value }
          powertrainTractionBatteryChargingAddedEnergy { timestamp value }
        }
      }
    `,
  },

  // 8. OBD-II diagnostic signals
  {
    name: "8. OBD-II diagnostic data",
    query: `
      query OBDDiagnostics($tokenId: Int!) {
        signalsLatest(tokenId: $tokenId) {
          obdEngineLoad { timestamp value }
          obdShortTermFuelTrim1 { timestamp value }
          obdLongTermFuelTrim1 { timestamp value }
          obdFuelPressure { timestamp value }
          obdMAP { timestamp value }
          obdIntakeTemp { timestamp value }
          obdRunTime { timestamp value }
          obdDistanceWithMIL { timestamp value }
          obdDistanceSinceDTCClear { timestamp value }
          obdBarometricPressure { timestamp value }
          obdStatusDTCCount { timestamp value }
          obdDTCList { timestamp value }
          obdIsPluggedIn { timestamp value }
        }
      }
    `,
  },

  // 9. Aggregated time series with multiple signals and filters
  {
    name: "9. Multi-signal time series with aggregations",
    query: `
      query AggregatedTimeSeries($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "15m", from: $from, to: $to) {
          timestamp
          speed(agg: AVG)
          powertrainCombustionEngineSpeed(agg: MAX)
          exteriorAirTemperature(agg: AVG)
          powertrainFuelSystemRelativeLevel(agg: MIN)
          powertrainTransmissionTravelledDistance(agg: LAST)
          lowVoltageBatteryCurrentVoltage(agg: AVG)
          chassisAxleRow1WheelLeftTirePressure(agg: AVG)
          chassisAxleRow1WheelRightTirePressure(agg: AVG)
        }
      }
    `,
  },

  // 10. Attestations query
  {
    name: "10. Attestations with filters",
    query: `
      query VehicleAttestations($tokenId: Int, $after: Time, $limit: Int) {
        attestations(
          tokenId: $tokenId
          filter: { after: $after, limit: $limit }
        ) {
          id
          vehicleTokenId
          time
          attestation
          type
          source
          dataVersion
          producer
          signature
          tags
        }
      }
    `,
  },
];

// ══════════════════════════════════════════════════════════════════════════════
// 10 Additional Tests - Events & Attestations Focus
// ══════════════════════════════════════════════════════════════════════════════

const eventsAndAttestationsQueries = [
  // 1. Basic events query
  {
    name: "1. Basic events query",
    query: `
      query BasicEvents($tokenId: Int!, $from: Time!, $to: Time!) {
        events(tokenId: $tokenId, from: $from, to: $to) {
          timestamp
          name
          source
          durationNs
          metadata
        }
      }
    `,
  },

  // 2. Events with harsh acceleration filter
  {
    name: "2. Events - harsh acceleration behavior",
    query: `
      query HarshAccelerationEvents($tokenId: Int!, $from: Time!, $to: Time!) {
        events(
          tokenId: $tokenId
          from: $from
          to: $to
          filter: {
            tags: { containsAny: ["behavior.harshAcceleration"] }
          }
        ) {
          timestamp
          name
          source
          durationNs
          metadata
        }
      }
    `,
  },

  // 3. Events with harsh braking filter
  {
    name: "3. Events - harsh braking behavior",
    query: `
      query HarshBrakingEvents($tokenId: Int!, $from: Time!, $to: Time!) {
        events(
          tokenId: $tokenId
          from: $from
          to: $to
          filter: {
            tags: { containsAny: ["behavior.harshBraking"] }
          }
        ) {
          timestamp
          name
          source
          durationNs
          metadata
        }
      }
    `,
  },

  // 4. Events with multiple behavior tags
  {
    name: "4. Events - multiple behavior tags filter",
    query: `
      query MultipleBehaviorEvents($tokenId: Int!, $from: Time!, $to: Time!) {
        events(
          tokenId: $tokenId
          from: $from
          to: $to
          filter: {
            tags: { 
              containsAny: [
                "behavior.harshAcceleration", 
                "behavior.harshBraking", 
                "behavior.harshCornering"
              ] 
            }
          }
        ) {
          timestamp
          name
          source
          durationNs
        }
      }
    `,
  },

  // 5. Events with safety collision filter
  {
    name: "5. Events - safety collision detection",
    query: `
      query CollisionEvents($tokenId: Int!, $from: Time!, $to: Time!) {
        events(
          tokenId: $tokenId
          from: $from
          to: $to
          filter: {
            tags: { containsAny: ["safety.collision"] }
          }
        ) {
          timestamp
          name
          source
          durationNs
          metadata
        }
      }
    `,
  },

  // 6. Events with name filter
  {
    name: "6. Events - filter by event name",
    query: `
      query EventsByName($tokenId: Int!, $from: Time!, $to: Time!, $eventName: String!) {
        events(
          tokenId: $tokenId
          from: $from
          to: $to
          filter: {
            name: { eq: $eventName }
          }
        ) {
          timestamp
          name
          source
          durationNs
        }
      }
    `,
  },

  // 7. Attestations by subject
  {
    name: "7. Attestations - query by subject",
    query: `
      query AttestationsBySubject($subject: String!) {
        attestations(subject: $subject) {
          id
          vehicleTokenId
          time
          attestation
          type
          source
          dataVersion
          producer
          signature
          tags
        }
      }
    `,
  },

  // 8. Attestations with source filter
  {
    name: "8. Attestations - filter by source address",
    query: `
      query AttestationsBySource($tokenId: Int!, $source: Address!) {
        attestations(
          tokenId: $tokenId
          filter: { source: $source }
        ) {
          id
          vehicleTokenId
          time
          type
          source
          dataVersion
        }
      }
    `,
  },

  // 9. Attestations with time range and data version
  {
    name: "9. Attestations - time range and data version filter",
    query: `
      query AttestationsTimeRange($tokenId: Int!, $before: Time!, $after: Time!, $dataVersion: String) {
        attestations(
          tokenId: $tokenId
          filter: { 
            before: $before, 
            after: $after,
            dataVersion: $dataVersion
          }
        ) {
          id
          vehicleTokenId
          time
          attestation
          type
          dataVersion
          producer
        }
      }
    `,
  },

  // 10. Attestations with tags filter
  {
    name: "10. Attestations - filter by tags",
    query: `
      query AttestationsByTags($tokenId: Int!) {
        attestations(
          tokenId: $tokenId
          filter: {
            tags: { containsAny: ["vin", "odometer", "health"] }
            limit: 50
          }
        ) {
          id
          vehicleTokenId
          time
          type
          tags
          signature
        }
      }
    `,
  },
];

// ══════════════════════════════════════════════════════════════════════════════
// 10 Pagination & Time Windowing Queries
// ══════════════════════════════════════════════════════════════════════════════

const paginationQueries = [
  // 1. Attestations with limit pagination
  {
    name: "1. Attestations - limit pagination (page 1)",
    query: `
      query AttestationsPage1($tokenId: Int!) {
        attestations(
          tokenId: $tokenId
          filter: { limit: 10 }
        ) {
          id
          vehicleTokenId
          time
          type
        }
      }
    `,
  },

  // 2. Attestations with limit and time cursor
  {
    name: "2. Attestations - time-based cursor pagination",
    query: `
      query AttestationsAfterTime($tokenId: Int!, $cursor: Time!) {
        attestations(
          tokenId: $tokenId
          filter: { after: $cursor, limit: 20 }
        ) {
          id
          time
          type
          source
        }
      }
    `,
  },

  // 3. Time series with fine-grained interval (1 minute)
  {
    name: "3. Time series - 1 minute interval pagination",
    query: `
      query MinuteIntervalSignals($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "1m", from: $from, to: $to) {
          timestamp
          speed(agg: AVG)
          powertrainTractionBatteryStateOfChargeCurrent(agg: AVG)
        }
      }
    `,
  },

  // 4. Time series with 5 minute interval
  {
    name: "4. Time series - 5 minute interval pagination",
    query: `
      query FiveMinuteIntervalSignals($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "5m", from: $from, to: $to) {
          timestamp
          speed(agg: AVG)
          exteriorAirTemperature(agg: AVG)
          powertrainFuelSystemRelativeLevel(agg: MIN)
        }
      }
    `,
  },

  // 5. Time series with 30 minute interval
  {
    name: "5. Time series - 30 minute interval pagination",
    query: `
      query ThirtyMinuteIntervalSignals($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "30m", from: $from, to: $to) {
          timestamp
          speed(agg: MAX)
          powertrainTransmissionTravelledDistance(agg: LAST)
          lowVoltageBatteryCurrentVoltage(agg: AVG)
        }
      }
    `,
  },

  // 6. Time series with 1 hour interval
  {
    name: "6. Time series - 1 hour interval pagination",
    query: `
      query HourlyIntervalSignals($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "1h", from: $from, to: $to) {
          timestamp
          speed(agg: AVG)
          powertrainCombustionEngineSpeed(agg: MAX)
          obdEngineLoad(agg: AVG)
        }
      }
    `,
  },

  // 7. Time series with 24 hour interval (daily)
  {
    name: "7. Time series - daily interval pagination",
    query: `
      query DailyIntervalSignals($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "24h", from: $from, to: $to) {
          timestamp
          powertrainTransmissionTravelledDistance(agg: LAST)
          powertrainFuelSystemRelativeLevel(agg: AVG)
        }
      }
    `,
  },

  // 8. Attestations with before/after window
  {
    name: "8. Attestations - time window pagination",
    query: `
      query AttestationsWindow($tokenId: Int!, $before: Time!, $after: Time!) {
        attestations(
          tokenId: $tokenId
          filter: { before: $before, after: $after, limit: 50 }
        ) {
          id
          time
          type
          attestation
        }
      }
    `,
  },

  // 9. Segments with custom config (pagination-like)
  {
    name: "9. Segments - configurable trip detection",
    query: `
      query ConfigurableSegments($tokenId: Int!, $from: Time!, $to: Time!) {
        segments(
          tokenId: $tokenId
          from: $from
          to: $to
          mechanism: frequencyAnalysis
          config: {
            minIdleSeconds: 180
            minSegmentDurationSeconds: 120
            signalCountThreshold: 5
          }
        ) {
          startTime
          endTime
          durationSeconds
          isOngoing
          startedBeforeRange
        }
      }
    `,
  },

  // 10. Attestations with ID filter (specific record lookup)
  {
    name: "10. Attestations - specific ID lookup",
    query: `
      query AttestationById($id: String!) {
        attestations(
          filter: { id: $id, limit: 1 }
        ) {
          id
          vehicleTokenId
          time
          attestation
          type
          source
          dataVersion
          producer
          signature
          tags
        }
      }
    `,
  },
];

// ══════════════════════════════════════════════════════════════════════════════
// 5 Complex Location Filtering Queries
// ══════════════════════════════════════════════════════════════════════════════

const locationFilteringQueries = [
  // 1. Circle filter - San Francisco downtown
  {
    name: "1. Location - circle filter (SF downtown)",
    query: `
      query LocationCircleSF($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "15m", from: $from, to: $to) {
          timestamp
          currentLocationCoordinates(
            agg: LAST
            filter: {
              inCircle: {
                center: { latitude: 37.7749, longitude: -122.4194 }
                radius: 5
              }
            }
          ) {
            latitude
            longitude
            hdop
          }
          speed(agg: AVG)
        }
      }
    `,
  },

  // 2. Circle filter - large radius (50km)
  {
    name: "2. Location - large radius circle filter (50km)",
    query: `
      query LocationLargeCircle($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "1h", from: $from, to: $to) {
          timestamp
          currentLocationCoordinates(
            agg: FIRST
            filter: {
              inCircle: {
                center: { latitude: 40.7128, longitude: -74.0060 }
                radius: 50
              }
            }
          ) {
            latitude
            longitude
            hdop
          }
          powertrainTransmissionTravelledDistance(agg: LAST)
        }
      }
    `,
  },

  // 3. Polygon filter - rectangular geofence
  {
    name: "3. Location - polygon filter (rectangular geofence)",
    query: `
      query LocationPolygonRect($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "10m", from: $from, to: $to) {
          timestamp
          currentLocationCoordinates(
            agg: LAST
            filter: {
              inPolygon: [
                { latitude: 37.80, longitude: -122.45 }
                { latitude: 37.80, longitude: -122.40 }
                { latitude: 37.75, longitude: -122.40 }
                { latitude: 37.75, longitude: -122.45 }
              ]
            }
          ) {
            latitude
            longitude
            hdop
          }
          speed(agg: AVG)
          isIgnitionOn(agg: LAST)
        }
      }
    `,
  },

  // 4. Polygon filter - complex shape (pentagon)
  {
    name: "4. Location - polygon filter (pentagon geofence)",
    query: `
      query LocationPolygonComplex($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "5m", from: $from, to: $to) {
          timestamp
          currentLocationCoordinates(
            agg: AVG
            filter: {
              inPolygon: [
                { latitude: 34.0522, longitude: -118.2437 }
                { latitude: 34.0622, longitude: -118.2337 }
                { latitude: 34.0572, longitude: -118.2237 }
                { latitude: 34.0472, longitude: -118.2287 }
                { latitude: 34.0472, longitude: -118.2387 }
              ]
            }
          ) {
            latitude
            longitude
            hdop
          }
          currentLocationHeading(agg: LAST)
          currentLocationAltitude(agg: AVG)
        }
      }
    `,
  },

  // 5. Location with multiple aggregations and signals
  {
    name: "5. Location - multi-signal with circle filter",
    query: `
      query LocationMultiSignal($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "30m", from: $from, to: $to) {
          timestamp
          currentLocationCoordinates(
            agg: RAND
            filter: {
              inCircle: {
                center: { latitude: 51.5074, longitude: -0.1278 }
                radius: 25
              }
            }
          ) {
            latitude
            longitude
            hdop
          }
          currentLocationLatitude(agg: AVG)
          currentLocationLongitude(agg: AVG)
          currentLocationAltitude(agg: AVG)
          currentLocationHeading(agg: LAST)
          speed(agg: MAX)
          angularVelocityYaw(agg: AVG)
          dimoAftermarketHDOP(agg: MIN)
          dimoAftermarketNSAT(agg: MAX)
        }
      }
    `,
  },
];

// ══════════════════════════════════════════════════════════════════════════════
// Condensed Schema Examples (from comments in condensed schema)
// ══════════════════════════════════════════════════════════════════════════════

const condensedSchemaExamples = [
  {
    name: "[Condensed L155] Latest signals example",
    query: `query Latest($tokenId: Int!) { signalsLatest(tokenId: $tokenId) { lastSeen speed { timestamp value } powertrainTractionBatteryStateOfChargeCurrent { timestamp value } } }`,
  },
  {
    name: "[Condensed L156] Time series example",
    query: `query TimeSeries($tokenId: Int!, $from: Time!, $to: Time!) { signals(tokenId: $tokenId, interval: "1h", from: $from, to: $to) { timestamp speed(agg: AVG) } }`,
  },
  {
    name: "[Condensed L157] Available signals example",
    query: `query Available($tokenId: Int!) { availableSignals(tokenId: $tokenId) dataSummary(tokenId: $tokenId) { numberOfSignals firstSeen lastSeen } }`,
  },
  {
    name: "[Condensed L158] Trips/segments example",
    query: `query Trips($tokenId: Int!, $from: Time!, $to: Time!) { segments(tokenId: $tokenId, from: $from, to: $to, mechanism: frequencyAnalysis) { startTime endTime durationSeconds } }`,
  },
  {
    name: "[Condensed L159] VIN credential example",
    query: `query VIN($tokenId: Int!) { vinVCLatest(tokenId: $tokenId) { vin recordedBy recordedAt countryCode } }`,
  },
];

// ══════════════════════════════════════════════════════════════════════════════
// Edge Case / Advanced Queries
// ══════════════════════════════════════════════════════════════════════════════

const edgeCaseQueries = [
  {
    name: "Signal source filter",
    query: `
      query FilteredSignals($tokenId: Int!) {
        signalsLatest(tokenId: $tokenId, filter: { source: "tesla" }) {
          lastSeen
          speed { timestamp value }
        }
      }
    `,
  },
  {
    name: "Device activity query",
    query: `
      query DeviceLastActive($tokenId: Int) {
        deviceActivity(by: { tokenId: $tokenId }) {
          lastActive
        }
      }
    `,
  },
  {
    name: "POM verifiable credential",
    query: `
      query POMCredential($tokenId: Int!) {
        pomVCLatest(tokenId: $tokenId) {
          vehicleTokenId
          recordedBy
          vehicleContractAddress
          validFrom
          rawVC
        }
      }
    `,
  },
  {
    name: "Location aggregation with circle filter",
    query: `
      query LocationInArea($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "30m", from: $from, to: $to) {
          timestamp
          currentLocationCoordinates(
            agg: LAST
            filter: { inCircle: { center: { latitude: 37.7749, longitude: -122.4194 }, radius: 10 } }
          ) {
            latitude
            longitude
            hdop
          }
        }
      }
    `,
  },
  {
    name: "String aggregation signals",
    query: `
      query StringSignals($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "1h", from: $from, to: $to) {
          timestamp
          powertrainType(agg: TOP)
          obdDTCList(agg: LAST)
          dimoAftermarketSSID(agg: LAST)
          dimoAftermarketWPAState(agg: LAST)
          powertrainCombustionEngineEngineOilLevel(agg: LAST)
          powertrainFuelSystemSupportedFuelTypes(agg: TOP)
        }
      }
    `,
  },
  {
    name: "Segment detection with changePointDetection",
    query: `
      query ChangePointSegments($tokenId: Int!, $from: Time!, $to: Time!) {
        segments(
          tokenId: $tokenId
          from: $from
          to: $to
          mechanism: changePointDetection
          config: { 
            minIdleSeconds: 600, 
            minSegmentDurationSeconds: 300,
            signalCountThreshold: 5
          }
        ) {
          startTime
          endTime
          durationSeconds
          isOngoing
        }
      }
    `,
  },
  {
    name: "Engine and powertrain signals",
    query: `
      query PowertrainData($tokenId: Int!) {
        signalsLatest(tokenId: $tokenId) {
          isIgnitionOn { timestamp value }
          powertrainType { timestamp value }
          powertrainCombustionEngineSpeed { timestamp value }
          powertrainCombustionEngineTPS { timestamp value }
          powertrainCombustionEngineTorque { timestamp value }
          powertrainCombustionEngineMAF { timestamp value }
          powertrainCombustionEngineECT { timestamp value }
          powertrainCombustionEngineEOT { timestamp value }
          powertrainCombustionEngineEOP { timestamp value }
          powertrainTransmissionCurrentGear { timestamp value }
          powertrainTransmissionTemperature { timestamp value }
          powertrainRange { timestamp value }
        }
      }
    `,
  },
  {
    name: "Tire pressure and doors/windows",
    query: `
      query VehicleStatus($tokenId: Int!) {
        signalsLatest(tokenId: $tokenId) {
          chassisAxleRow1WheelLeftTirePressure { timestamp value }
          chassisAxleRow1WheelRightTirePressure { timestamp value }
          chassisAxleRow2WheelLeftTirePressure { timestamp value }
          chassisAxleRow2WheelRightTirePressure { timestamp value }
          cabinDoorRow1DriverSideIsOpen { timestamp value }
          cabinDoorRow1DriverSideWindowIsOpen { timestamp value }
          cabinDoorRow1PassengerSideIsOpen { timestamp value }
          cabinDoorRow2DriverSideIsOpen { timestamp value }
        }
      }
    `,
  },
  {
    name: "Float filter in time series",
    query: `
      query FilteredTimeSeries($tokenId: Int!, $from: Time!, $to: Time!) {
        signals(tokenId: $tokenId, interval: "5m", from: $from, to: $to) {
          timestamp
          speed(agg: AVG, filter: { gt: 0, lte: 120 })
          powertrainTractionBatteryStateOfChargeCurrent(agg: AVG, filter: { gte: 20, lte: 80 })
        }
      }
    `,
  },
  {
    name: "Events with source filter",
    query: `
      query EventsBySource($tokenId: Int!, $from: Time!, $to: Time!) {
        events(
          tokenId: $tokenId
          from: $from
          to: $to
          filter: {
            source: { in: ["autopi", "smartcar", "tesla"] }
          }
        ) {
          timestamp
          name
          source
          durationNs
        }
      }
    `,
  },
];

// ══════════════════════════════════════════════════════════════════════════════
// Test Runner
// ══════════════════════════════════════════════════════════════════════════════

function validateQuery(
  schema: GraphQLSchema,
  queryName: string,
  queryStr: string
): { valid: boolean; errors: string[] } {
  try {
    const doc = parse(queryStr);
    const errors = validate(schema, doc);
    return {
      valid: errors.length === 0,
      errors: errors.map((e) => e.message),
    };
  } catch (e) {
    return {
      valid: false,
      errors: [(e as Error).message],
    };
  }
}

// Run tests
console.log("═══════════════════════════════════════════════════════════════");
console.log("DIMO Telemetry Schema Validation Test");
console.log("Validating queries from condensed schema against full schema");
console.log("═══════════════════════════════════════════════════════════════\n");

let passed = 0;
let failed = 0;

console.log("📋 Core Queries (10):\n");
for (const { name, query } of testQueries) {
  const result = validateQuery(fullSchema, name, query);
  if (result.valid) {
    console.log(`  ✅ ${name}`);
    passed++;
  } else {
    console.log(`  ❌ ${name}`);
    result.errors.forEach((e) => console.log(`     └─ ${e}`));
    failed++;
  }
}

console.log("\n📋 Events & Attestations Queries (10):\n");
for (const { name, query } of eventsAndAttestationsQueries) {
  const result = validateQuery(fullSchema, name, query);
  if (result.valid) {
    console.log(`  ✅ ${name}`);
    passed++;
  } else {
    console.log(`  ❌ ${name}`);
    result.errors.forEach((e) => console.log(`     └─ ${e}`));
    failed++;
  }
}

console.log("\n📋 Pagination & Time Windowing Queries (10):\n");
for (const { name, query } of paginationQueries) {
  const result = validateQuery(fullSchema, name, query);
  if (result.valid) {
    console.log(`  ✅ ${name}`);
    passed++;
  } else {
    console.log(`  ❌ ${name}`);
    result.errors.forEach((e) => console.log(`     └─ ${e}`));
    failed++;
  }
}

console.log("\n📋 Complex Location Filtering Queries (5):\n");
for (const { name, query } of locationFilteringQueries) {
  const result = validateQuery(fullSchema, name, query);
  if (result.valid) {
    console.log(`  ✅ ${name}`);
    passed++;
  } else {
    console.log(`  ❌ ${name}`);
    result.errors.forEach((e) => console.log(`     └─ ${e}`));
    failed++;
  }
}

console.log("\n📋 Condensed Schema Examples (5):\n");
for (const { name, query } of condensedSchemaExamples) {
  const result = validateQuery(fullSchema, name, query);
  if (result.valid) {
    console.log(`  ✅ ${name}`);
    passed++;
  } else {
    console.log(`  ❌ ${name}`);
    result.errors.forEach((e) => console.log(`     └─ ${e}`));
    failed++;
  }
}

console.log("\n📋 Edge Case Queries (10):\n");
for (const { name, query } of edgeCaseQueries) {
  const result = validateQuery(fullSchema, name, query);
  if (result.valid) {
    console.log(`  ✅ ${name}`);
    passed++;
  } else {
    console.log(`  ❌ ${name}`);
    result.errors.forEach((e) => console.log(`     └─ ${e}`));
    failed++;
  }
}

console.log("\n═══════════════════════════════════════════════════════════════");
console.log(`Results: ${passed} passed, ${failed} failed`);
console.log("═══════════════════════════════════════════════════════════════");

// Real bun:test case so a failure is counted and does not process.exit and abort
// the other suites that load after this file.
describe("telemetry schema validation", () => {
  it("all curated example queries validate against the schema", () => {
    expect(failed).toBe(0);
  });
});

