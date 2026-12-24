package com.postdelegate.app

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class AnalyticsTest {
    @Test
    fun readsPassTheRangeAndOnlyTheZonesTheServerBucketsIn() {
        assertEquals("/analytics/trends?days=30", analyticsPath("trends", 30))
        assertEquals(
            "/analytics/best-times?days=7&timezone=America%2FArgentina%2FBuenos_Aires",
            analyticsPath("best-times", 7, "timezone" to "America/Argentina/Buenos_Aires"),
        )
        // without a zone the server uses UTC
        assertEquals("/analytics/best-times?days=90", analyticsPath("best-times", 90, "timezone" to null))
        assertEquals("/analytics/top-posts?days=30&sort=engagement&order=desc&limit=10", topPostsPath(30))
        assertEquals("/analytics/trends?days=7&integration=ch%201", analyticsPath("trends", 7, "integration" to "ch 1"))
        assertEquals("/analytics/abc?date=30", channelAnalyticsPath("abc", 30))
        assertEquals("/analytics/post/p%2F1?date=7", postAnalyticsPath("p/1", 7))
        assertEquals("/posts/p1/statistics", postStatisticsPath("p1"))
    }

    @Test
    fun aZoneTheServerRefusesFallsBackToUtc() = runBlocking {
        val asked = mutableListOf<String?>()
        val answer = inZone("Mars/Base") { zone ->
            asked += zone
            if (zone != null) throw ApiException(400, "timezone must be a valid IANA time-zone")
            "utc"
        }
        assertEquals("utc", answer)
        assertEquals(listOf("Mars/Base", null), asked)

        // any other failure is the caller's
        val failure = runCatching { inZone("Asia/Qatar") { throw ApiException(500, "down") } }.exceptionOrNull()
        assertEquals(500, (failure as ApiException).status)
    }

    @Test
    fun readsTheTrends() {
        val trends = parseTrends(JSONObject("""
            {
              "from": "2026-11-30", "to": "2026-12-02", "firstSnapshot": "2026-11-20", "collecting": true,
              "comparison": [
                {"key": "followers", "current": 12, "previous": 4, "change": 200},
                {"key": "published", "current": 3, "previous": 0, "change": null},
                {"key": "engagement", "current": null, "previous": null, "change": null},
                {"key": "views", "current": "40", "previous": 50, "change": -20}
              ],
              "followers": {"dates": ["2026-11-30", "2026-12-01", "2026-12-02"], "total": [null, 100, 112], "channels": []}
            }
        """.trimIndent()))
        assertEquals(listOf("followers", "published", "engagement", "views"), trends.comparison.map { it.key })
        assertEquals(PeriodComparison("followers", 12.0, 4.0, 200.0), trends.comparison[0])
        assertNull(trends.comparison[1].change)
        assertNull(trends.comparison[2].current)
        assertEquals(40.0, trends.comparison[3].current)
        assertEquals(listOf(null, 100.0, 112.0), trends.followers)
        assertEquals("2026-12-02", trends.dates.last())
        assertTrue(trends.collecting)

        // a series that doesn't line up with its dates isn't drawn
        val uneven = parseTrends(JSONObject("""{"followers": {"dates": ["a", "b"], "total": [1]}}"""))
        assertTrue(uneven.followers.isEmpty())
        assertTrue(uneven.dates.isEmpty())
    }

    @Test
    fun readsTheBestTimes() {
        val heatmap = JSONArray().apply {
            repeat(7) { day -> put(JSONArray().apply { repeat(24) { hour -> put(if (day == 2 && hour == 9) 1.5 else 0) } }) }
        }
        val best = parseBestTimes(JSONObject()
            .put("timezone", "Asia/Qatar").put("basis", "engagement").put("posts", 14).put("required", 10)
            .put("bestDays", JSONArray().put(JSONObject().put("weekday", 2).put("score", 1.5).put("posts", 3)))
            .put("bestHours", JSONArray().put(JSONObject().put("hour", 9)).put(JSONObject().put("hour", 30)))
            .put("heatmap", heatmap))
        assertEquals("Asia/Qatar", best.timezone)
        assertTrue(best.byEngagement)
        assertEquals(listOf(2), best.bestDays)
        // an hour outside the day is dropped
        assertEquals(listOf(9), best.bestHours)
        assertEquals(1.5, best.heatmap[2][9], 0.0)

        val counted = parseBestTimes(JSONObject().put("basis", "publish_count").put("heatmap", JSONArray().put(JSONArray())))
        assertFalse(counted.byEngagement)
        assertEquals("UTC", counted.timezone)
        assertTrue(counted.heatmap.isEmpty())
    }

    @Test
    fun readsTheTopPosts() {
        val posts = parseTopPosts(JSONObject("""
            {
              "total": 2,
              "channels": [],
              "posts": [
                {
                  "id": "a-1", "postId": "post-1", "externalId": "x",
                  "channel": {"id": "ch-1", "name": "Shop", "picture": null, "identifier": "instagram"},
                  "title": "Summer sale", "url": "https://example.com/p", "publishedAt": "2026-12-01T10:00:00.000Z",
                  "views": 1200, "likes": 40, "comments": 5, "shares": null, "clicks": null, "engagement": 45, "engagementRate": 3.75
                },
                {"id": "a-2", "postId": null, "channel": null, "title": null, "publishedAt": "nope", "views": null, "engagement": null},
                {"postId": "no-id"}
              ]
            }
        """.trimIndent()))
        assertEquals(2, posts.size)
        val top = posts.first()
        assertEquals("post-1", top.postId)
        assertEquals(AnalyticsChannelRef("ch-1", "Shop", "instagram", null), top.channel)
        assertEquals("Summer sale", top.title)
        assertEquals(Instant.parse("2026-12-01T10:00:00Z"), top.publishedAt)
        assertEquals(1200.0, top.views)
        assertNull(top.shares)
        assertEquals(45.0, top.engagement)
        // a post published outside PostDelegate has no statistics to open
        assertNull(posts[1].postId)
        assertNull(posts[1].publishedAt)
    }

    @Test
    fun readsChannelAndPostSeries() {
        val series = parseSeries(JSONArray("""
            [
              {"label": "Impressions", "percentageChange": 5, "data": [{"total": "10", "date": "2026-12-01"}, {"total": 15, "date": "2026-12-02"}]},
              {"label": "Engagement rate", "average": true, "data": [{"total": 2, "date": "d"}, {"total": 4, "date": "e"}]}
            ]
        """.trimIndent()))!!
        assertEquals(listOf(10.0, 15.0), series[0].points)
        assertEquals(25.0, series[0].total, 0.0)
        assertEquals(3.0, series[1].total, 0.0)
        assertTrue(series[1].average)
        // an error answer reads as no analytics, never as a list
        assertNull(parseSeries(JSONObject().put("message", "x")))

        val missing = parsePostAnalytics(JSONObject().put("missing", true))
        assertTrue(missing.missing)
        assertTrue(parsePostAnalytics(JSONArray()).series.isEmpty())
        assertFalse(parsePostAnalytics(JSONArray()).missing)
    }

    @Test
    fun formatsWeightedRangeValuesAndSkipsMissingMeasurements() {
        val series = parseSeries(JSONArray("""
            [
              {"label":"No rows"},
              {"label":"Empty", "data":[]},
              {"label":"Missing", "data":[{"total":null}]},
              {"label":"Duration","unit":"seconds","average":true,"rangeAverage":90,"data":[{"total":100},{"total":50}]},
              {"label":"Percentage","unit":"percent","average":true,"rangeAverage":45,"data":[{"total":50},{"total":25}]},
              {"label":"Views","snapshot":{"date":"2026-12-01","posts":2},"data":[{"total":0}]}
            ]
        """.trimIndent()))!!
        assertEquals(3, series.size)
        assertEquals(90.0, series[0].total, 0.0)
        assertEquals(String.format("%d:%02d", 1, 30), seriesTotalText(series[0]))
        assertEquals(String.format("%.2f%%", 45.0), seriesTotalText(series[1]))
        assertEquals(0.0, series[2].total, 0.0)
        assertEquals("Lifetime total for the latest 2 public videos as of 2026-12-01", snapshotText(series[2]))
        assertNull(snapshotText(series[0]))
    }

    @Test
    fun readsShortLinkClicks() {
        val clicks = parseShortLinks(JSONObject("""
            {"clicks": [{"short": "https://pd.link/a", "original": "https://shop.example/a", "clicks": "7"}, {"original": "x"}]}
        """.trimIndent()))
        assertEquals(listOf(ShortLinkClicks("https://pd.link/a", "https://shop.example/a", 7.0)), clicks)
        assertTrue(parseShortLinks(JSONObject()).isEmpty())
    }

    @Test
    fun formatsChanges() {
        assertEquals("+200%", changeText(200.0))
        assertEquals("−20%", changeText(-20.0))
        assertEquals("0%", changeText(0.0))
        assertNull(changeText(null))
        assertEquals("–", metricText(null))
    }
}
