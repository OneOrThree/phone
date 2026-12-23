import XCTest
import StoreKit
import StoreKitTest

final class StoreTests: XCTestCase {
    func testPurchaseRestoreAndRefund() async throws {
        let config = try XCTUnwrap(Bundle(for: StoreTests.self).url(forResource: "Cattus", withExtension: "storekit"))
        let session = try SKTestSession(contentsOf: config)
        session.storefront = "KOR"
        session.disableDialogs = true
        session.clearTransactions()
        defer { session.clearTransactions() }
        let sku = "cattus.christmas"
        let products = try await Product.products(for: [sku])
        let product = try XCTUnwrap(products.first)
        XCTAssertEqual(product.type, .nonConsumable)
        print("StoreKit test product", product.id, product.displayPrice, product.priceFormatStyle.currencyCode)
        XCTAssertEqual(product.priceFormatStyle.currencyCode, "KRW")
        // 한국 스토어에서 고객에게 표시된 원화와 거래에 기록된 밀리 단위를 모두 확인한다.
        XCTAssertEqual(product.displayPrice.filter { $0.isNumber }, "7900")
        let token = UUID()
        let transaction = try await session.buyProduct(identifier: sku, options: [.appAccountToken(token)])
        XCTAssertEqual(transaction.appAccountToken, token)
        XCTAssertEqual(transaction.productID, sku)
        let payload = try XCTUnwrap(JSONSerialization.jsonObject(with: transaction.jsonRepresentation) as? [String: Any])
        XCTAssertEqual(payload["price"] as? Int, 7_900_000)
        XCTAssertEqual(payload["currency"] as? String, "KRW")
        await transaction.finish()
        guard case .verified(let restored) = await Transaction.currentEntitlement(for: sku) else {
            return XCTFail("Missing entitlement")
        }
        XCTAssertEqual(restored.id, transaction.id)
        try session.refundTransaction(identifier: UInt(transaction.id))
        for _ in 0..<50 {
            if case .verified(let revoked) = await Transaction.latest(for: sku),
               revoked.revocationDate != nil,
               await Transaction.currentEntitlement(for: sku) == nil {
                return
            }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        XCTFail("StoreKit did not revoke the refunded purchase")
    }
}
