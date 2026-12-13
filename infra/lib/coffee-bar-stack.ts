// The whole app in one stack, all serverless in us-east-1:
//   S3 + CloudFront for the static site and drink photos,
//   API Gateway HTTP API + Lambda (Node.js, arm64) behind /api/*,
//   one DynamoDB table (on-demand, point-in-time recovery).
// Cloudflare (DNS proxy + Access) sits in front of CloudFront and is set up
// outside this stack. See docs/decisions/0001-serverless-aws.md.
import { join } from 'node:path';
import { Duration, RemovalPolicy, Stack, StackProps, CfnOutput } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaAuthorizer, HttpLambdaResponseType } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as ssm from 'aws-cdk-lib/aws-ssm';

export interface CoffeeBarStackProps extends StackProps {
  parameterPrefix: string;
  appHostname?: string;
  certificateArn?: string;
  /**
   * The SES-verified address the "drink is ready" email comes from. Leave it
   * out and the email is switched off (the app hides the option).
   */
  readyEmailFrom?: string;
}

const apiSrc = join(import.meta.dirname, '..', '..', 'api', 'src');

export class CoffeeBarStack extends Stack {
  constructor(scope: Construct, id: string, props: CoffeeBarStackProps) {
    super(scope, id, props);
    const p = props.parameterPrefix;

    // Values resolved by CloudFormation at deploy time; never written to the repo.
    const teamDomain = ssm.StringParameter.valueForStringParameter(this, `${p}/access/team-domain`);
    const audience = ssm.StringParameter.valueForStringParameter(this, `${p}/access/audience`);
    const firstBarista = ssm.StringParameter.valueForStringParameter(this, `${p}/people/first-barista`);

    const table = new dynamodb.TableV2(this, 'Table', {
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billing: dynamodb.Billing.onDemand(),
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: RemovalPolicy.RETAIN,
      globalSecondaryIndexes: [
        {
          indexName: 'GSI1',
          partitionKey: { name: 'GSI1PK', type: dynamodb.AttributeType.STRING },
          sortKey: { name: 'GSI1SK', type: dynamodb.AttributeType.STRING },
        },
        {
          indexName: 'GSI2',
          partitionKey: { name: 'GSI2PK', type: dynamodb.AttributeType.STRING },
          sortKey: { name: 'GSI2SK', type: dynamodb.AttributeType.STRING },
        },
      ],
    });

    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const photoBucket = new s3.Bucket(this, 'PhotoBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const fnDefaults = {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(10),
      bundling: { format: OutputFormat.ESM, minify: true },
    };

    const authorizerFn = new NodejsFunction(this, 'AuthorizerFn', {
      ...fnDefaults,
      entry: join(apiSrc, 'auth', 'authorizer.ts'),
      environment: { ACCESS_TEAM_DOMAIN: teamDomain, ACCESS_AUDIENCE: audience },
    });

    const apiFn = new NodejsFunction(this, 'ApiFn', {
      ...fnDefaults,
      entry: join(apiSrc, 'index.ts'),
      environment: {
        TABLE_NAME: table.tableName,
        PHOTO_BUCKET: photoBucket.bucketName,
        FIRST_BARISTA_EMAIL: firstBarista,
        ...(props.readyEmailFrom ? { READY_EMAIL_FROM: props.readyEmailFrom } : {}),
      },
    });
    table.grantReadWriteData(apiFn);
    photoBucket.grantPut(apiFn);

    if (props.readyEmailFrom) {
      // Send only as the ready-email address, through its SES identity (the address or its domain).
      const domain = props.readyEmailFrom.split('@')[1];
      apiFn.addToRolePolicy(
        new iam.PolicyStatement({
          actions: ['ses:SendEmail'],
          resources: [props.readyEmailFrom, domain].map((id) =>
            this.formatArn({ service: 'ses', resource: 'identity', resourceName: id }),
          ),
          conditions: { StringEquals: { 'ses:FromAddress': props.readyEmailFrom } },
        }),
      );
    }

    const authorizer = new HttpLambdaAuthorizer('AccessAuthorizer', authorizerFn, {
      responseTypes: [HttpLambdaResponseType.SIMPLE],
      identitySource: ['$request.header.Cf-Access-Jwt-Assertion'],
      resultsCacheTtl: Duration.minutes(5),
    });

    const api = new apigw.HttpApi(this, 'Api', {
      defaultAuthorizer: authorizer,
    });
    // One catch-all route; the Lambda routes by path (api/src/routes.ts).
    api.addRoutes({
      path: '/api/{proxy+}',
      methods: [apigw.HttpMethod.ANY],
      integration: new HttpLambdaIntegration('ApiProxyIntegration', apiFn),
    });

    const apiOrigin = new origins.HttpOrigin(`${api.apiId}.execute-api.${this.region}.amazonaws.com`);

    const distribution = new cloudfront.Distribution(this, 'Site', {
      defaultRootObject: 'index.html',
      domainNames: props.appHostname ? [props.appHostname] : undefined,
      certificate: props.certificateArn
        ? acm.Certificate.fromCertificateArn(this, 'Cert', props.certificateArn)
        : undefined,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      additionalBehaviors: {
        '/api/*': {
          origin: apiOrigin,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
        },
        '/photos/*': {
          origin: origins.S3BucketOrigin.withOriginAccessControl(photoBucket),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        },
      },
    });

    new CfnOutput(this, 'DistributionDomain', { value: distribution.distributionDomainName });
    new CfnOutput(this, 'SiteBucketName', { value: siteBucket.bucketName });
    new CfnOutput(this, 'TableName', { value: table.tableName });
  }
}
