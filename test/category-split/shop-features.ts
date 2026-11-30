/**
 * Fixture shop features for the scenarios: BFF feature modules in the shape a shop writes them (docs/extending.md),
 * independent of the demo (a shop that deletes the demo keeps these tests).
 *
 * - `UnservedModule`: a module that only imports another, the way a larger shop groups its features, whose route
 *   reads a kind the config does not serve.
 */
import { Controller, Get, Module } from "@nestjs/common";
import { Reads } from "@core/integration-kit";

@Reads("nothingServed")
@Controller("unserved")
export class UnservedController {
  @Get()
  get() {
    return {};
  }
}

@Module({ controllers: [UnservedController] })
class UnservedInnerModule {}

@Module({ imports: [UnservedInnerModule] })
export class UnservedModule {}
