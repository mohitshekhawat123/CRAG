ALTER TABLE "Order"
  DROP CONSTRAINT "Order_total_matches_check",
  ADD CONSTRAINT "Order_discountPaise_check" CHECK ("discountPaise" BETWEEN 0 AND "subtotalPaise"),
  ADD CONSTRAINT "Order_total_matches_check"
    CHECK ("totalPaise" = "subtotalPaise" - "discountPaise" + "shippingPaise");
